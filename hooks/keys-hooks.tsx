import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderSurface } from 'claude-code'
import type { Question } from '../types'

// Tap buttons for using Claude Code from a phone, shown only when useful:
//   turn running        -> ■ Stop
//   draft typed         -> ◀ ▶ / « » (cursor, word jump), "more" -> ⌫ Clear, ⏎ Send
//   dim suggestion      -> ⏎ Send (sends Claude Code's proposed prompt)
//   answer with code    -> Copy (its first code block)
//   question asked      -> one number per option (2 a row), ⌨ to type, ✓ Done
//   permission asked    -> Yes / No
// Placement header (default): a block at the right edge over the header's free
// corner (register.tsx leaves 18 columns); the draft's last rows wrap before it.
// The header menu's ⌨ Keys turns them all off and on.
const draft = atom({ plugin: 'hud', key: 'draft' } as const, '')
const turnId = atom({ plugin: 'hud', key: 'turnId' } as const, null)
const answer = atom({ plugin: 'hud', key: 'answer' } as const, '')
const isCopied = atom({ plugin: 'hud', key: 'isCopied' } as const, false)
const pending = atom({ plugin: 'hud', key: 'pending' } as const, null)
const question = atom({ plugin: 'hud', key: 'question' } as const, null)
// Tap buttons on or off: the header menu's ⌨ Keys flips it (register.tsx).
const keysOn = atom({ plugin: 'hud', key: 'keysOn' } as const, true)
// Which page of the typing buttons shows: 1 arrows, 2 Clear / Send.
const page = atom({ plugin: 'hud', key: 'page' } as const, 1)
// Claude Code's dim suggestion in the empty box (Tab / right arrow takes it).
const suggestion = atom({ plugin: 'hud', key: 'suggestion' } as const, '')

// Answers given by a tap, by ask id. The permission hook polls this map.
const answers = new Map<string, 'yes' | 'no'>()
// Settings, from the /config menu (plugin.json userConfig); a change there
// reloads the module, so register() sets these again.
let WAIT_MS = 10 * 60 * 1000
let placement: 'right' | 'header' | 'band' = 'header'
let headerOffset = 1
let HEADER_ROWS = 7
let isPermissionOn = true
let isQuestionOn = true
const NEVER = new Set(['AskUserQuestion', 'ExitPlanMode'])

// Answers to option questions, by question id. DIALOG = use the normal dialog.
const choices = new Map<string, string>()
const DIALOG = '\u0000dialog'

type Choice = {
  question: string
  header?: string
  kind?: string
  multiSelect?: boolean
  options?: { label: string }[]
}

// Waits for `isDone` by sleeping in a child process: the hook's clock stops
// while a `$` call is in flight, so a person can take their time.
const waitFor = async (
  $: { clock: { now: () => Promise<number> }; process: { run: (a: readonly string[]) => Promise<unknown> } },
  signal: AbortSignal,
  isDone: () => boolean,
) => {
  const started = await $.clock.now()
  while (!isDone() && !signal.aborted) {
    if ((await $.clock.now()) - started > WAIT_MS) return
    await $.process.run(['sleep', '0.5'])
  }
}

const describe = (tool: string, input: unknown): string => {
  const i = (input ?? {}) as Record<string, unknown>
  const pick = ['command', 'file_path', 'url', 'pattern', 'path', 'description', 'prompt']
    .map(k => i[k])
    .find(v => typeof v === 'string') as string | undefined
  const what = pick ?? JSON.stringify(input ?? {})
  const one = what.replace(/\s+/g, ' ').trim()
  return `${tool}: ${one.length > 200 ? one.slice(0, 199) + '…' : one}`
}

// `label` is what the right edge shows (short); `long`, where given, is the
// band's fuller label.
type Btn = { key: string; label: string; primary: boolean; long?: string; thin?: boolean }
// Rows of buttons: a row with two buttons splits its width (the arrows).
type View = { title: string | null; rows: Btn[][]; isAsk: boolean; legend?: string[] }
const each = (bs: Btn[]): Btn[][] => bs.map(b => [b])

const OVERLAY_WIDTH = 18
let ROWS_PER_BUTTON = 3

// Set by the renders: whether a turn runs, and which buttons the overlay drew
// last ('' for none). The band draws buttons only when the overlay has not
// drawn exactly these, so the two never show the same buttons twice.
let isWorking = false
let overlayKey = ''
// What the overlay last met, for /keys to report.
let lastOverlay: { floatRows: number; floatColumns: number; result: string } | null = null
// The last pointer events the buttons got, with ms since the one before, for
// /keys: shows whether the terminal sends 'down' when the finger lands.
const pointerLog: string[] = []
let lastError = ''
let pointerAt = 0

// The buttons laid out to fit the room at the right edge: tall single
// column first, then two per row, then 1-row-high buttons, then both.
// The arrows stay a pair. Null where nothing fits.
type Fit = { rows: Btn[][]; rowsPerButton: number; width: number; heights: number[] }
function layout(rows: Btn[][], floatRows: number, floatColumns: number): Fit | null {
  // Single buttons two by two, in order; rows that are already pairs (the
  // arrows) stay whole, after them.
  const thin = rows.filter(r => r.every(b => b.thin))
  rows = rows.filter(r => !r.every(b => b.thin))
  const singles = rows.filter(r => r.length === 1).flat()
  const pairs: Btn[][] = []
  for (let i = 0; i < singles.length; i += 2) pairs.push(singles.slice(i, i + 2))
  pairs.push(...rows.filter(r => r.length > 1))
  rows = [...rows, ...thin]
  pairs.push(...thin)
  const heights = ROWS_PER_BUTTON >= 3 ? [3, 2, 1] : [1]
  for (const rowsPerButton of heights) {
    for (const [packed, width] of [
      [rows, OVERLAY_WIDTH],
      [pairs, OVERLAY_WIDTH * 2 - 4],
    ] as const) {
      const w = Math.min(width, floatColumns)
      const minWidth = packed.some(r => r.length > 1) ? 16 : 10
      const hs = (packed as Btn[][]).map(r => (r.every(b => b.thin) ? 1 : rowsPerButton))
      if (w >= minWidth && hs.reduce((a, b) => a + b, 0) <= floatRows) {
        return { rows: packed as Btn[][], rowsPerButton, width: w, heights: hs }
      }
    }
  }
  return null
}

const keyOf = (v: View | null): string =>
  v === null ? '' : JSON.stringify(v.rows.map(r => r.map(b => b.label)))

// The first code block of an answer (fenced, else a line that is only
// `inline code`), '' when there is none.
function codeOf(text: string): string {
  const fenced = /```[^\n]*\n([\s\S]*?)```/.exec(text)
  if (fenced) return fenced[1].replace(/\n$/, '')
  const line = /^\s*`([^`\n]+)`\s*$/m.exec(text)
  return line ? line[1] : ''
}

// Wrapping the draft's last row before the header buttons: a virtual line
// break (drawn, never in the text) where that row would run under them.
// Terminal columns come from the band's bodyColumns (+5); the prompt's text
// starts after "❯ ". wrapAdjust corrects both by hand.
let terminalColumns = 0
let wrapAdjust = 0
let isWrapOn = true
let wrapRows = 2
// One row of a word wrap from `pos`, at most `w` columns: where the next row
// starts (after the space it breaks at, else a hard break at `w`).
function rowEnd(text: string, pos: number, end: number, w: number): number {
  if (end - pos <= w) return end
  const sp = text.lastIndexOf(' ', pos + w - 1)
  return sp >= pos ? sp + 1 : pos + w
}
// Every break the draft needs, all drawn by us so the engine wraps nothing on
// its own: the last wrapRows rows short (beside the buttons), laid from the
// end back; everything before them in full rows.
function wrapBreaks(text: string): number[] {
  if (terminalColumns <= 0) return []
  const full = terminalColumns - 4 + wrapAdjust
  const short = terminalColumns - 3 + wrapAdjust - OVERLAY_WIDTH - 1
  if (full < 10 || short < 5) return []
  const breaks: number[] = []
  // The short rows, from the end back.
  let end = text.length
  let left = wrapRows
  let head = 0
  while (left > 0) {
    const start = text.lastIndexOf('\n', end - 1) + 1
    if (end - start <= short) {
      left--
      if (start === 0) {
        head = -1
        break
      }
      end = start - 1
      head = start - 1
      continue
    }
    // A row ending at `end`: start after a space within `short`, else hard.
    let b = end - short
    const sp = text.indexOf(' ', b - 1)
    if (sp !== -1 && sp + 1 > b - 1 && sp + 1 < end && sp + 1 - b < short) b = sp + 1
    breaks.push(b)
    left--
    end = b
    head = b
  }
  // The rows before them: full width, from the start.
  if (head > 0) {
    let pos = 0
    while (pos < head) {
      const nl = text.indexOf('\n', pos)
      const stop = nl === -1 || nl > head ? head : nl
      while (pos < stop) {
        const next = rowEnd(text, pos, stop, full)
        if (next < stop) breaks.push(next)
        pos = next
      }
      pos = stop === nl ? stop + 1 : stop
    }
  }
  return breaks.sort((a, b) => a - b)
}
async function paintWrap($: EngineInterface, text: string): Promise<void> {
  const at = placement === 'header' && isWrapOn && overlayKey !== '' ? wrapBreaks(text) : []
  await $.prompt
    .paint({ text, decorations: at.map(b => ({ start: b, end: b, virtualText: '\n' })) })
    .catch(() => undefined)
}

// Quick arrow taps: same arrow again within STREAK_MS counts up the streak.
const STREAK_MS = 700
let streak = 0
let streakKey = ''
let streakAt = 0

// Where a word jump lands: the start of the word before the cursor, or the
// end of the word after it.
function wordStop(text: string, cursor: number, back: boolean): number {
  const isWord = (c: string | undefined) => c !== undefined && /\S/.test(c)
  let at = cursor
  if (back) {
    while (at > 0 && !isWord(text[at - 1])) at--
    while (at > 0 && isWord(text[at - 1])) at--
  } else {
    while (at < text.length && !isWord(text[at])) at++
    while (at < text.length && isWord(text[at])) at++
  }
  return at
}

// What to offer right now, as one list both drawings share.
async function view($: EngineInterface): Promise<View | null> {
  if (!(await read($, keysOn))) return null
  const ask = await read($, pending)
  if (ask !== null) {
    return {
      title: `Allow? ${ask.label}`,
      isAsk: true,
      rows: each([
        { key: 'yes', label: '✓ Yes', primary: true },
        { key: 'no', label: '✗ No', primary: false },
      ]),
    }
  }
  const q = await read($, question)
  if (q !== null) {
    const head = `${q.header ? q.header + ' · ' : ''}${q.total > 1 ? `${q.index + 1}/${q.total} · ` : ''}`
    // The right edge shows only the numbers; the band lists what they stand for.
    const mark = (label: string) => (q.multi ? (q.picked.includes(label) ? '☑' : '☐') : '')
    const options: Btn[] = q.options.map((label, i) => ({
      key: `opt:${i}`,
      label: `${mark(label)}${i + 1}`,
      long: `${mark(label)}${mark(label) ? ' ' : ''}${i + 1}. ${label}`,
      primary: false,
    }))
    const tail: Btn[] = [
      ...(q.multi ? [{ key: 'done', label: '✓', long: '✓ Done', primary: true }] : []),
      { key: 'type', label: '⌨', long: '⌨ Type…', primary: false },
    ]
    // Two options a row, big; ✓ / ⌨ in a thin row under them.
    const rows: Btn[][] = []
    for (let i = 0; i < options.length; i += 2) rows.push(options.slice(i, i + 2))
    rows.push(tail.map(b => ({ ...b, thin: true })))
    return {
      title: `${head}${q.question}`,
      isAsk: true,
      rows,
      legend: q.options.map((label, i) => `${mark(label)}${mark(label) ? ' ' : ''}${i + 1}. ${label}`),
    }
  }
  if (isWorking) {
    return (await read($, turnId)) === null
      ? null
      : { title: null, isAsk: false, rows: [[{ key: 'stop', label: '■ Stop', primary: true }]] }
  }
  // While typing: page 1 the arrows, page 2 Clear and Send; ⋯ flips them.
  if ((await read($, draft)).trim() !== '') {
    const more: Btn[] = [{ key: 'page', label: 'more', long: 'more', primary: false, thin: true }]
    if ((await read($, page)) === 2) {
      return {
        title: null,
        isAsk: false,
        rows: [
          [
            { key: 'clear', label: '⌫ Clear', primary: false },
            { key: 'send', label: '⏎ Send', primary: true },
          ],
          more,
        ],
      }
    }
    return {
      title: null,
      isAsk: false,
      rows: [
        [
          { key: 'left', label: '◀', primary: false },
          { key: 'right', label: '▶', primary: false },
        ],
        [
          { key: 'wleft', label: '«', long: '« word', primary: false },
          { key: 'wright', label: '»', long: 'word »', primary: false },
        ],
        more,
      ],
    }
  }
  if ((await read($, suggestion)).trim() !== '') {
    const rows: Btn[][] = [[{ key: 'send-suggestion', label: '⏎ Send', long: '⏎ Send suggestion', primary: true }]]
    if ((await read($, answer)) !== '' && !(await read($, isCopied))) {
      rows.push([{ key: 'copy', label: 'Copy', primary: false }])
    }
    return { title: null, isAsk: false, rows }
  }
  if ((await read($, answer)) !== '' && !(await read($, isCopied))) {
    return {
      title: null,
      isAsk: false,
      rows: [[{ key: 'copy', label: 'Copy', primary: true }]],
    }
  }
  return null
}

// What each button does, whichever drawing it was tapped in.
async function act($: EngineInterface, key: string, surface?: RenderSurface): Promise<void> {
  const ask = await read($, pending)
  if (ask !== null) {
    if (key === 'yes' || key === 'no') {
      answers.set(ask.id, key)
      await update($, pending, () => null)
    }
    return
  }
  const q = await read($, question)
  if (q !== null) {
    const finish = async (value: string) => {
      choices.set(q.id, value)
      await update($, question, () => null)
    }
    if (key === 'type') return finish(DIALOG)
    if (key === 'done') return q.picked.length > 0 ? finish(q.picked.join(', ')) : undefined
    const m = /^opt:(\d+)$/.exec(key)
    const label = m ? q.options[Number(m[1])] : undefined
    if (label === undefined) return
    if (!q.multi) return finish(label)
    await update($, question, cur =>
      cur === null || cur.id !== q.id
        ? cur
        : {
            ...cur,
            picked: cur.picked.includes(label)
              ? cur.picked.filter(l => l !== label)
              : [...cur.picked, label],
          },
    )
    return
  }
  switch (key) {
    case 'stop': {
      const id = await read($, turnId)
      if (id !== null) await $.turn.abort({ turnId: id }).catch(() => undefined)
      await update($, turnId, () => null)
      return
    }
    case 'page':
      await update($, page, p => (p === 2 ? 1 : 2))
      return
    case 'send': {
      const box = await $.prompt.read()
      if (box.text.trim() === '') return
      await $.prompt.fill({ text: '' })
      await update($, draft, () => '')
      await update($, page, () => 1)
      // A /command runs as a command; anything else is a prompt.
      const slash = /^\/(\S+)\s*([\s\S]*)$/.exec(box.text.trim())
      if (slash) await $.command.run({ command: slash[1], args: slash[2] })
      else await $.prompt.submit({ text: box.text, asUser: true })
      return
    }
    case 'send-suggestion': {
      const text = await read($, suggestion)
      const box = await $.prompt.read()
      await update($, suggestion, () => '')
      if (box.text.trim() !== '' || text.trim() === '') return
      // A suggested /command runs as a command; anything else is a prompt.
      const slash = /^\/(\S+)\s*([\s\S]*)$/.exec(text.trim())
      if (slash) await $.command.run({ command: slash[1], args: slash[2] })
      else await $.prompt.submit({ text, asUser: true })
      return
    }
    case 'clear':
      await $.prompt.fill({ text: '' })
      await update($, draft, () => '')
      await update($, page, () => 1)
      return
    case 'copy': {
      const r = await $.ui.copy({ text: await read($, answer), surface })
      if (r.isCopied) {
        await update($, isCopied, () => true)
        $.ui.toast('Copied')
      } else {
        $.ui.toast(`Copy failed: ${r.reason}`)
      }
      return
    }
    case 'left':
    case 'right':
    case 'wleft':
    case 'wright': {
      const box = await $.prompt.read()
      const back = key === 'left' || key === 'wleft'
      let at = box.cursor
      if (key === 'wleft' || key === 'wright') {
        at = wordStop(box.text, box.cursor, back)
      } else {
        // Quick taps in a row go further: 1, then 3, then 5 characters.
        const now = await $.clock.now().catch(() => 0)
        streak = key === streakKey && now - streakAt < STREAK_MS ? streak + 1 : 0
        streakKey = key
        streakAt = now
        const n = streak >= 4 ? 5 : streak >= 2 ? 3 : 1
        for (let i = 0; i < n; i++) {
          const step = back ? -1 : 1
          let next = Math.max(0, Math.min(box.text.length, at + step))
          // Keep a surrogate pair (an emoji) whole.
          const code = box.text.charCodeAt(next - (step < 0 ? 0 : 1))
          if (code >= 0xdc00 && code <= 0xdfff && next > 0 && next < box.text.length) next += step
          at = next
        }
      }
      if (at !== box.cursor) await $.prompt.fill({ text: box.text, cursor: at })
      return
    }
  }
}

// The events the header (register.tsx) hooks too: a plugin hooks each once,
// so register.tsx calls these from its own hooks.
export async function keysSessionStart($: EngineInterface): Promise<void> {
  await $.command.register({ name: 'keys', description: 'Show the tap buttons settings and how to change them' })
  // A draft already in the box (restored, resumed): show its buttons now.
  const box = await $.prompt.read().catch(() => null)
  if (box !== null) await update($, draft, () => box.text)
}
export async function keysPromptChange($: EngineInterface, text: string, origin: string): Promise<void> {
  await update($, draft, () => text)
  if (text === '') await update($, page, () => 1)
  await paintWrap($, text)
  // Submitted or cleared by the engine: its suggestion is used up.
  if (origin === 'clear' && text === '') await update($, suggestion, () => '')
}
// Typing, deleting and cursor moves come as prompt.edit, not prompt.change:
// keep the draft current so the buttons show at once.
export async function keysPromptEdit($: EngineInterface, text: string): Promise<void> {
  await update($, draft, () => text)
  if (text === '') await update($, page, () => 1)
  await paintWrap($, text)
}
export async function keysTurnStart($: EngineInterface, id: string): Promise<void> {
  await update($, turnId, () => id)
  await update($, suggestion, () => '')
}
export async function keysTurnComplete($: EngineInterface, text: string): Promise<void> {
  await update($, turnId, () => null)
  // Copy only when the answer holds something to copy: its first code block.
  const code = codeOf(text)
  await update($, answer, () => code)
  if (code !== '') await update($, isCopied, () => false)
}

export const register: Register = (on, options) => {
  placement = options.placement === 'band' ? 'band' : options.placement === 'right' ? 'right' : 'header'
  headerOffset = typeof options.headerOffset === 'number' ? Math.max(-12, Math.min(12, Math.round(options.headerOffset))) : 1
  wrapAdjust = typeof options.wrapAdjust === 'number' ? Math.max(-20, Math.min(20, Math.round(options.wrapAdjust))) : 0
  isWrapOn = options.wrapText !== false
  wrapRows = typeof options.wrapRows === 'number' ? Math.max(1, Math.min(6, Math.round(options.wrapRows))) : 2
  ROWS_PER_BUTTON = options.size === 'small' ? 1 : 3
  HEADER_ROWS = typeof options.headerRows === 'number' ? Math.max(1, Math.min(12, Math.round(options.headerRows))) : 7
  isPermissionOn = options.permissionButtons !== false
  isQuestionOn = options.questionButtons !== false
  const minutes = typeof options.waitMinutes === 'number' ? options.waitMinutes : 10
  WAIT_MS = Math.max(1, Math.min(120, minutes)) * 60 * 1000

  // /keys: the settings now, and how to change them.
  on('command.run', { command: 'keys' }, () => ({
    text: [
      'hud tap buttons (change them in /config, or type the line shown):',
      `  placement: ${placement}  (right | header | band)  ->  /config hud.placement=header`,
      `  headerOffset: ${headerOffset}  (placement=header only; lower = lower)  ->  /config hud.headerOffset=${headerOffset - 1}`,
      `  headerRows: ${HEADER_ROWS}  (placement=header only; rows the buttons may use)  ->  /config hud.headerRows=${HEADER_ROWS - 1}`,
      `  wrapText: ${isWrapOn}, wrapRows: ${wrapRows}, wrapAdjust: ${wrapAdjust} (terminal ${terminalColumns} cols)  ->  /config hud.wrapAdjust=${wrapAdjust - 1}`,
      `  size: ${ROWS_PER_BUTTON === 3 ? 'big' : 'small'}  ->  /config hud.size=${ROWS_PER_BUTTON === 3 ? 'small' : 'big'}`,
      `  permissionButtons: ${isPermissionOn}  ->  /config hud.permissionButtons=${!isPermissionOn}`,
      `  questionButtons: ${isQuestionOn}  ->  /config hud.questionButtons=${!isQuestionOn}`,
      `  waitMinutes: ${WAIT_MS / 60000}  ->  /config hud.waitMinutes=5`,
      lastOverlay === null
        ? '  right-edge room: not seen yet (fullscreen terminal only)'
        : `  right-edge room: ${lastOverlay.floatRows} rows x ${lastOverlay.floatColumns} columns; last: ${lastOverlay.result}`,
      `  last taps: ${pointerLog.length === 0 ? 'none yet' : pointerLog.join(' ')}`,
      `  last error: ${lastError === '' ? 'none' : lastError}`,
    ].join('\n'),
  }))

  // The engine's (or a plugin's) dim suggestion: one tap sends it as is.
  on('prompt.suggest', async ($, e, next) => {
    const r = await next(e)
    await update($, suggestion, () => (r.isShown ? e.text : ''))
    return r
  })

  // A permission question that reaches the person: show Yes / No in the band
  // and wait for a tap. The engine's own dialog stays the fallback: if nobody
  // taps within WAIT_MS, or the dialog is answered first, the hook steps aside.
  on('classic.PermissionRequest', async ($, e, next) => {
    if (!isPermissionOn || NEVER.has(e.tool_name) || !(await read($, keysOn))) return next(e)

    const id = `${await $.clock.now()}-${e.tool_name}`
    await update($, pending, () => ({ id, label: describe(e.tool_name, e.tool_input) }))
    try {
      await waitFor($, next.signal, () => answers.has(id))
    } finally {
      await update($, pending, p => (p?.id === id ? null : p))
    }

    const answer = answers.get(id)
    answers.delete(id)
    if (answer === 'yes') return { decision: { behavior: 'allow' } }
    if (answer === 'no') {
      return { decision: { behavior: 'deny', message: 'The user said no.', interrupt: true } }
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  // An option question (AskUserQuestion): one button per option in the band.
  // Answered by taps, the tool is answered here and no dialog opens. Type…,
  // no tap within WAIT_MS, or a question that is not a plain choice: the
  // normal dialog asks instead.
  on('tool.call', { tool: 'AskUserQuestion' }, async ($, e, next) => {
    if (!isQuestionOn || !(await read($, keysOn))) return next(e)
    const qs = ((e as unknown as { questions?: Choice[] }).questions ?? []) as Choice[]
    const isPlain = (q: Choice) =>
      (q.kind ?? 'choice') === 'choice' && Array.isArray(q.options) && q.options.length > 0
    if (qs.length === 0 || !qs.every(isPlain)) return next(e)

    const base = `${await $.clock.now()}`
    const picked: Record<string, string> = {}
    try {
      for (const [index, q] of qs.entries()) {
        const id = `${base}-${index}`
        const shown: Question = {
          id,
          header: q.header ?? '',
          question: q.question,
          options: (q.options ?? []).map(o => o.label),
          multi: q.multiSelect === true,
          index,
          total: qs.length,
          picked: [],
        }
        await update($, question, () => shown)
        await waitFor($, next.signal, () => choices.has(id))
        const a = choices.get(id)
        choices.delete(id)
        if (a === undefined || a === DIALOG) {
          await update($, question, () => null)
          return next(e)
        }
        picked[q.question] = a
      }
    } finally {
      await update($, question, () => null)
    }

    const said = Object.entries(picked)
      .map(([q, a]) => `"${q}"="${a}"`)
      .join(', ')
    return {
      result: { questions: qs, answers: picked } as never,
      text: `User has answered your questions: ${said}. You can now continue with the user's answers in mind.`,
    }
  }).catch(($, e, next) => next(e))

  // The big buttons: a zero-width cell beside the prompt whose Box floats up
  // over the conversation, pinned to the right edge.
  on('ui.render', { component: 'BesidePrompt' }, async ($, e, next) => {
    isWorking = e.props.isWorking
    const v = await view($)
    const isSurface = e.surface === 'terminal' || e.surface === 'desktop'
    const isHeader = placement === 'header'
    const room = isHeader ? HEADER_ROWS : e.props.floatRows
    // In the header only pinned-header's free corner: OVERLAY_WIDTH columns.
    const cols = isHeader ? Math.min(OVERLAY_WIDTH, e.props.floatColumns) : e.props.floatColumns
    const fit = v === null ? null : layout(v.rows, room, cols)
    const isDrawn = placement !== 'band' && isSurface && fit !== null
    lastOverlay = {
      floatRows: e.props.floatRows,
      floatColumns: e.props.floatColumns,
      result:
        v === null ? 'nothing to show' : !isSurface ? `not on ${e.surface}` : placement === 'band'
          ? 'placement is band'
          : fit === null
            ? `no room for ${v.rows.flat().length} buttons`
            : `drawn ${fit.rows.length} rows x ${fit.rowsPerButton} high`,
    }
    const key = isDrawn ? keyOf(v) : ''
    if (key !== overlayKey) {
      overlayKey = key
      // Let the band drop (or take back) its copy of the buttons.
      $.ui.invalidate('ui.render')
    }
    if (!isDrawn || fit === null) {
      return next(e)
    }

    const { Box, Client } = $.ui.resolve(e)
    // Width 0: a wider cell (tried in 0.20.0 so the prompt text would wrap
    // before the buttons) cut the prompt line and pushed the buttons down.
    return (
      <Box width={0}>
        {isHeader ? (
          <Box position="absolute" bottom={headerOffset} right={0}>
            <Client
              key="keys"
              module="./keys.tsx"
              width={fit.width}
              height={fit.heights.reduce((a, b) => a + b, 0)}
              props={{
                rows: fit.rows.map(r => r.map(({ key, label, primary, thin }) => ({ key, label, primary, thin: thin === true }))),
                rowsPerButton: fit.rowsPerButton,
                heights: fit.heights,
                width: fit.width,
              }}
            />
          </Box>
        ) : (
        <Box position="absolute" anchor="above" right={0}>
          <Client
            key="keys"
            module="./keys.tsx"
            width={fit.width}
            height={fit.heights.reduce((a, b) => a + b, 0)}
            props={{
              rows: fit.rows.map(r => r.map(({ key, label, primary, thin }) => ({ key, label, primary, thin: thin === true }))),
              rowsPerButton: fit.rowsPerButton,
              heights: fit.heights,
              width: fit.width,
            }}
          />
        </Box>
        )}
      </Box>
    )
  })

  on('ui.message', async ($, e, next) => {
    const d = e.data as { k?: unknown; p?: unknown } | null
    if (typeof d?.p === 'string') {
      const now = await $.clock.now().catch(() => pointerAt)
      pointerLog.push(`${d.p}=${String(d.k)}+${pointerAt === 0 ? 0 : now - pointerAt}ms`)
      pointerAt = now
      if (pointerLog.length > 8) pointerLog.shift()
    }
    const k = d?.k
    if (typeof k === 'string') {
      try {
        await act($, k, e.surface)
      } catch (err) {
        lastError = `${k}: ${String((err as Error)?.message ?? err)}`.slice(0, 600)
      }
    }
    return next(e)
  })

  // The band above the prompt: the question being asked, and the buttons
  // wherever the overlay is not showing them.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    isWorking = e.props.isWorking
    terminalColumns = e.props.bodyColumns + 5

    const v = await view($)
    if (v === null) return next(e)
    const showButtons = keyOf(v) !== overlayKey
    if (v.title === null && !showButtons) return next(e)

    const { Box, Button, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        {v.title !== null ? <Text bold>{v.title}</Text> : null}
        {v.legend !== undefined && !showButtons
          ? v.legend.map((line, i) => <Text key={`legend:${i}`}>{line}</Text>)
          : null}
        {showButtons ? (
          <Box gap={1} flexWrap="wrap">
            {v.rows.flat().map(b => (
              <Button
                key={b.key}
                label={b.long ?? b.label}
                variant={b.primary ? 'primary' : 'secondary'}
                onPress={press => act($, b.key, press.surface)}
              />
            ))}
          </Box>
        ) : null}
      </Box>
    )
  })
}
