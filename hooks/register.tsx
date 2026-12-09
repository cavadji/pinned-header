import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderSurface } from 'claude-code'

import type { Callout, HeaderInfo, Made, Usage } from '../types'
import { keysPromptChange, keysPromptEdit, keysSessionStart, keysTurnComplete, keysTurnStart, register as registerKeys } from './keys-hooks'

const frame = atom({ plugin: 'hud', key: 'frame' } as const, 0)
const info = atom({ plugin: 'hud', key: 'info' } as const, null as HeaderInfo | null)
const usage = atom({ plugin: 'hud', key: 'usage' } as const, null as Usage | null)
const showVersion = atom({ plugin: 'hud', key: 'showVersion' } as const, false)
const title = atom({ plugin: 'hud', key: 'title' } as const, null as string | null)
const buttonsShown = atom({ plugin: 'hud', key: 'buttonsShown' } as const, false)
const colour = atom({ plugin: 'hud', key: 'colour' } as const, 0)
const colourMenu = atom({ plugin: 'hud', key: 'colourMenu' } as const, false)
const made = atom({ plugin: 'hud', key: 'made' } as const, [] as Made[])
const madeView = atom({ plugin: 'hud', key: 'madeView' } as const, -1)
const titleMode = atom({ plugin: 'hud', key: 'titleMode' } as const, false)
const typedTitle = atom({ plugin: 'hud', key: 'typedTitle' } as const, null as string | null)
const callout = atom({ plugin: 'hud', key: 'callout' } as const, null as Callout | null)
const note = atom({ plugin: 'hud', key: 'note' } as const, null as string | null)
// What the Copy button says for a few seconds after a press: copied, not copied, or its usual label.
// Tap buttons on or off (keys-hooks.tsx reads it); the menu's ⌨ Keys flips it.
const keysOn = atom({ plugin: 'hud', key: 'keysOn' } as const, true)
const copied = atom({ plugin: 'hud', key: 'copied' } as const, null as 'ok' | 'fail' | null)

// The mascot at its original size (9 columns), walking about in a 15-column space:
// as wide as "⏵⏵ auto mode on" under it.
type Step = { x: number; eyes: 'front' | 'left' | 'right' | 'blink'; walk?: boolean; wave?: boolean }
const EYES = { front: '▐▛███▜▌', left: '▐▛▜██▜▌', right: '▐▛██▛▜▌', blink: '▐█████▌' }
const SPACE = 15
const GAP = 2
// Columns the header's lines leave empty at the right edge for the tap buttons
// (keys-hooks.tsx) while they are on; the menu button is as wide.
const RIGHT_ROOM = 18
const steps = (xs: number[], eyes: Step['eyes'], walk = false): Step[] => xs.map(x => ({ x, eyes, walk }))
const SCRIPT: readonly Step[] = [
  ...steps([3, 3, 3, 3], 'front'), ...steps([3], 'blink'), ...steps([3, 3], 'right'),
  ...steps([4, 5, 6], 'right', true),
  ...steps([6, 6, 6], 'front'), ...steps([6], 'blink'), ...steps([6, 6], 'left'),
  ...steps([5, 4, 3, 2, 1, 0], 'left', true),
  ...[0, 0, 0, 0].map(x => ({ x, eyes: 'front' as const, wave: true })), ...steps([0, 0], 'front'),
  ...steps([1, 2, 3], 'right', true),
]

function mascot(n: number): string[] {
  const s = SCRIPT[n % SCRIPT.length] ?? { x: 3, eyes: 'front' }
  const arm = s.wave ? (n % 2 === 0 ? '▗' : '▝') : ' '
  const legs = s.walk && n % 2 === 1 ? '  ▝▘ ▘▝  ' : '  ▘▘ ▝▝  '
  const pad = ' '.repeat(s.x)
  return [` ${EYES[s.eyes]}${arm}`, '▝▜█████▛▘', legs].map(row => (pad + row).padEnd(SPACE))
}

const SPARKS = ['✶', '✷', '✸', '✹', '✺', '✹', '✸', '✷']

// The menu's actions, in the order drawn: version, colour, compact and stop as a text symbol
// alone, with spaces around it that belong to the button, so it is easy to tap.
const MENU = [
  { key: 'version', label: ' Ⓘ ' },
  { key: 'colour', label: ' ◑ ' },
  { key: 'title', label: '✎ Title' },
  { key: 'made', label: '▤ Arts' },
  { key: 'keys', label: '⌨ Keys' },
  { key: 'compact', label: ' ⇣ ' },
  { key: 'stop', label: ' ■ ' },
] as const

// The main colours to choose from: a 256-colour index (the same on any terminal scheme),
// the same colour at about half strength, a darker shade for the ••• button (a solid block
// looks brighter than text of the same colour), and its hex (for reference).
const PALETTE = [
  { name: 'Violet', fg: 141, half: 97, mid: 140, dark: 54, hex: '#af87ff' },
  { name: 'Blue', fg: 75, half: 25, mid: 74, dark: 17, hex: '#5fafff' },
  { name: 'Cyan', fg: 80, half: 30, mid: 73, dark: 23, hex: '#5fd7d7' },
  { name: 'Green', fg: 114, half: 65, mid: 108, dark: 22, hex: '#87d787' },
  { name: 'Gold', fg: 221, half: 136, mid: 179, dark: 58, hex: '#ffd75f' },
  { name: 'Orange', fg: 209, half: 130, mid: 173, dark: 52, hex: '#ff875f' },
  { name: 'Clay', fg: 173, half: 131, mid: 137, dark: 52, hex: '#d7875f' },
  { name: 'Pink', fg: 212, half: 132, mid: 175, dark: 53, hex: '#ff87d7' },
] as const

// Terminal colour codes: V the main colour, H the same at half strength, M in between
// (the big letters); set as each
// drawing starts, from the colour chosen (or the one shown while choosing).
const fg = (n: number): string => `\u001b[22;38;5;${n}m`
let V = fg(141)
let H = fg(97)
let M = fg(140)
let MAIN = 'ansi256(141)'
let MAIN_HALF = 'ansi256(97)'
let MAIN_DARK = 'ansi256(60)'
let MAIN_MID = 'ansi256(140)'
const D = '\u001b[2;39m'
const B = '\u001b[1m'
const R = '\u001b[0m'
// The menu button at the right end of the bottom line: as wide as the tap
// buttons above it, drawn like their thin "more" row (│ … │ on a light fill).
const BUTTON = RIGHT_ROOM

async function useColour($: EngineInterface): Promise<void> {
  const p = PALETTE[await read($, colour)] ?? PALETTE[0]
  V = fg(p.fg)
  H = fg(p.half)
  M = fg(p.mid)
  MAIN_MID = `ansi256(${p.mid})`
  MAIN = `ansi256(${p.fg})`
  MAIN_HALF = `ansi256(${p.half})`
  MAIN_DARK = `ansi256(${p.dark})`
}
// How long a menu left alone stays open.
const MENU_MS = 15000

const tidy = (path: string, home: string): string =>
  home !== '' && (path === home || path.startsWith(home + '/')) ? '~' + path.slice(home.length) : path

const width = (s: string): number => Array.from(s).length
const cut = (s: string, w: number): string => (width(s) <= w ? s : Array.from(s).slice(0, Math.max(w - 1, 0)).join('') + '…')
function centre(s: string, w: number): string {
  const t = cut(s, w)
  const left = Math.floor((w - width(t)) / 2)
  return ' '.repeat(left) + t + ' '.repeat(w - width(t) - left)
}

function count(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`
  return String(n)
}

// Euros per US dollar, from the European Central Bank's daily rate; null until read.
let eurPerUsd: number | null = null

async function readRate($: EngineInterface): Promise<void> {
  const r = await $.process
    .run(['curl', '-s', '--max-time', '8', 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml'], { timeoutMs: 10000 })
    .catch(() => null)
  const usdPerEur = Number(/currency='USD' rate='([0-9.]+)'/.exec(r?.stdout ?? '')?.[1])
  if (usdPerEur > 0) eurPerUsd = 1 / usdPerEur
}

// The bottom line's figures: tokens, the 5-hour limit, and the cost in euros.
function usageLine(u: Usage | null): string {
  if (u === null) {
    return 'waiting for first reply'
  }
  const parts: string[] = []
  if (u.tokens !== null) parts.push(`${count(u.tokens)} tokens`)
  const hours = u.limits.find(l => l.kind === 'five_hour')
  if (hours !== undefined) parts.push(`5h ${Math.round(hours.percent)}%`)
  if (u.cost !== null) parts.push(eurPerUsd !== null ? `€${(u.cost * eurPerUsd).toFixed(2)}` : `$${u.cost.toFixed(2)}`)
  return parts.length > 0 ? parts.join(' · ') : 'no figures yet'
}

function toUsage(
  context: { percent?: number; tokens?: number },
  rateLimits: readonly { kind: string; percentUsed: number }[],
  cost?: { usd: number },
): Usage {
  return {
    context: context.percent ?? null,
    tokens: context.tokens ?? null,
    cost: cost ? cost.usd : null,
    limits: rateLimits.map(r => ({ kind: r.kind, percent: r.percentUsed })),
  }
}

// What Claude Code is asking the person right now, seen as its dialog is drawn.
type Pending = { id: string; heading: string; label: string; detail: string }
let pending: Pending | null = null

// A question's label for the big letters: kept if it fits about 15 letters, else the fallback.
function shortLabel(label: string, fallback: string): string {
  return Array.from(label).length <= 15 ? label : fallback
}

// The rows drawn above a dialog of Claude Code's (the footer, and the header in it, may be
// hidden while it is up): the mascot, beside it the label highlighted and the detail.
function questionRows(ask: Pending, columns: number): { art: string[]; label: string; side: string[] } {
  const room = Math.max(columns - SPACE - GAP - 2, 10)
  return { art: mascot(0), label: ` ${cut(ask.label.toUpperCase(), room - 2)} `, side: ['', ...twoLines(ask.detail, room)] }
}

// A new question: keep it, and have the screen drawn again a moment later, once the dialog
// has its place (else the header can stay blank until the terminal repaints).
function showPending($: EngineInterface, ask: Pending): void {
  const isNew = pending === null || pending.id !== ask.id || pending.detail !== ask.detail
  pending = ask
  if (isNew) {
    $.clock.after(250, () => $.ui.invalidate('ui.render'))
    $.clock.after(1000, () => $.ui.invalidate('ui.render'))
  }
}

function describeCall(tool: string, input: unknown): string {
  const i = (input ?? {}) as Record<string, unknown>
  const what = i.command ?? i.file_path ?? i.path ?? i.url ?? i.pattern ?? i.description
  return typeof what === 'string' ? `${tool}: ${what.replace(/\s+/g, ' ')}` : tool
}

// Big letters: a 3-by-5 dot font drawn in braille dots, 3 rows tall and 4 columns a letter,
// for a short question in the header. A terminal has no larger font size of its own.
const FONT: Record<string, string> = {
  "A": '.#. #.# ### #.# #.#',
  "B": '##. #.# ##. #.# ##.',
  "C": '.## #.. #.. #.. .##',
  "D": '##. #.# #.# #.# ##.',
  "E": '### #.. ##. #.. ###',
  "F": '### #.. ##. #.. #..',
  "G": '.## #.. #.# #.# .##',
  "H": '#.# #.# ### #.# #.#',
  "I": '### .#. .#. .#. ###',
  "J": '..# ..# ..# #.# .#.',
  "K": '#.# #.# ##. #.# #.#',
  "L": '#.. #.. #.. #.. ###',
  "M": '#.# ### ### #.# #.#',
  "N": '##. #.# #.# #.# #.#',
  "O": '.#. #.# #.# #.# .#.',
  "P": '##. #.# ##. #.. #..',
  "Q": '.#. #.# #.# ##. .##',
  "R": '##. #.# ##. #.# #.#',
  "S": '.## #.. .#. ..# ##.',
  "T": '### .#. .#. .#. .#.',
  "U": '#.# #.# #.# #.# ###',
  "V": '#.# #.# #.# #.# .#.',
  "W": '#.# #.# ### ### #.#',
  "X": '#.# #.# .#. #.# #.#',
  "Y": '#.# #.# .#. .#. .#.',
  "Z": '### ..# .#. #.. ###',
  "0": '### #.# #.# #.# ###',
  "1": '.#. ##. .#. .#. ###',
  "2": '##. ..# .#. #.. ###',
  "3": '##. ..# .#. ..# ##.',
  "4": '#.# #.# ### ..# ..#',
  "5": '### #.. ##. ..# ##.',
  "6": '.## #.. ### #.# ###',
  "7": '### ..# .#. .#. .#.',
  "8": '### #.# ### #.# ###',
  "9": '### #.# ### ..# ##.',
  "?": '##. ..# .#. ... .#.',
  "!": '.#. .#. .#. ... .#.',
  ".": '... ... ... ... .#.',
  ",": '... ... ... .#. #..',
  ":": '... .#. ... .#. ...',
  "-": '... ... ### ... ...',
  "'": '.#. .#. ... ... ...',
}

// Big letters for short messages with no detail: the 3x5 font in solid half blocks, 3 columns
// and 3 rows a letter, a blank column between letters. Solid blocks read better than dots.

function bigText(text: string): string[] {
  const rows = ['', '', '']
  for (const [i, ch] of Array.from(text.toUpperCase()).entries()) {
    const g = (FONT[ch] ?? '... ... ... ... ...').split(' ')
    const on = (x: number, y: number): boolean => (g[y] ?? '...')[x] === '#'
    for (let r = 0; r < 3; r++) {
      if (i > 0) rows[r] += ' '
      for (let x = 0; x < 3; x++) {
        const top = on(x, r * 2)
        const bottom = on(x, r * 2 + 1)
        rows[r] += top && bottom ? '█' : top ? '▀' : bottom ? '▄' : ' '
      }
    }
  }
  return rows
}

// A message with a detail: its label in plain capitals, bold on the main colour (inverse),
// then the detail over the next 2 lines.
function labelled(label: string, detail: string, w: number, detailColour: string): string[] {
  const [a, b] = twoLines(detail, w)
  return [`${V}\u001b[1;7m ${cut(label.toUpperCase(), w - 2)} ${R}`, `${detailColour}${a}${R}`, `${detailColour}${b}${R}`]
}

// A short message alone in big letters; one with a detail as a highlighted label and the detail.
function shown(label: string, detail: string, w: number, n: number, detailColour: string): string[] {
  return detail.trim() === '' ? bigFit(label, w, n).map(row => `${M}${row}${R}`) : labelled(label, detail, w, detailColour)
}

// Big letters in a space of w columns: as they are when they fit, else scrolling left
// 2 columns (half a letter) a frame, round and round, with a gap between the end and the start.
function bigFit(text: string, w: number, n: number): string[] {
  const rows = bigText(text)
  const width = Array.from(rows[0] ?? '').length
  if (width <= w) return rows
  const loop = rows.map(row => Array.from(row + '      '))
  const total = loop[0]?.length ?? 1
  const start = (n * 2) % total
  return loop.map(cells => Array.from({ length: w }, (_, i) => cells[(start + i) % total]).join(''))
}

// Splits a text over 2 lines of the given width.
function twoLines(text: string, w: number): [string, string] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ')
  let first = ''
  let i = 0
  for (; i < words.length; i++) {
    const next = first === '' ? words[i] ?? '' : `${first} ${words[i]}`
    if (width(next) > w) break
    first = next
  }
  if (first === '') return [cut(text, w), '']
  return [first, cut(words.slice(i).join(' '), w)]
}

// The 3 lines right of the mascot: a question Claude Code is asking, a message,
// or (most of the time) state and job title, user and home, folder.
async function sideLines($: EngineInterface, n: number, w: number, isWorking: boolean): Promise<string[]> {
  // While a menu is open the big letters rest: no question or "do this" request moving in the
  // header, so the bottom line's buttons can be tapped. They come back when the menu closes.
  const isMenuOpen = (await read($, buttonsShown)) || (await read($, colourMenu)) || (await read($, madeView)) >= 0 || (await read($, titleMode))
  if (pending !== null && !isMenuOpen) {
    return shown(pending.label, pending.detail, w, n, V)
  }
  // What Claude's last reply asks the person to do, until the person sends something: big
  // letters when it is short and needs no detail, else the label highlighted and the detail.
  const ask = await read($, callout)
  if (ask !== null && !isMenuOpen) {
    return shown(ask.label, ask.detail, w, n, fg(247))
  }
  const typed = await read($, typedTitle)
  if (typed !== null) {
    // The end of what is typed stays in view: the big letters are cut from the left.
    return bigText(`${typed}_`).map(row => {
      const cells = Array.from(row)
      return `${M}${cells.slice(Math.max(cells.length - w, 0)).join('')}${R}`
    })
  }
  if (await read($, titleMode)) {
    // Still, not scrolling: the Auto and Type buttons are on the bottom line.
    const ask = 'New job title?'
    return bigFit(ask, w, 0).map(row => `${M}${row}${R}`)
  }
  const view = await read($, madeView)
  if (view >= 0) {
    const list = await read($, made)
    const item = list[view]
    if (item === undefined) {
      return [`${B}${V}▤ Artifacts of this session${R}`, `${fg(247)}Nothing yet: no file changed, no page published, no text to copy.${R}`, '']
    }
    if (item.kind === 'text') {
      const lines = item.link.split('\n').length
      return [
        `${B}${V}▤ ${view + 1}/${list.length}  text · ${lines} line${lines === 1 ? '' : 's'}, ${width(item.link)} characters${R}`,
        `${fg(247)}${cut(item.tidy, w)}${R}`,
        `${fg(243)}◀ ▶ to move · ⧉ Copy puts the whole text on the clipboard${R}`,
      ]
    }
    const link = width(item.tidy) > w ? '…' + Array.from(item.tidy).slice(-(w - 1)).join('') : item.tidy
    return [
      `${B}${V}▤ ${view + 1}/${list.length}  ${item.kind === 'page' ? 'page' : 'file'} · ${cut(item.label, w - 16)}${R}`,
      `${fg(247)}${link}${R}`,
      `${fg(243)}◀ ▶ to move · ⧉ Copy puts the ${item.kind === 'page' ? 'link' : 'path'} on the clipboard${R}`,
    ]
  }
  const message = await read($, note)
  if (message !== null) {
    const [a, b] = twoLines(message, w - 2)
    return [`${B}${V}✶ ${a}${R}`, `${V}  ${b}${R}`, `${D}  tap ••• above the prompt for the menu${R}`]
  }
  const data = await read($, info)
  if (data === null) {
    return ['', '', '']
  }
  const job = await read($, title)
  const isVersionShown = await read($, showVersion)
  const spark = SPARKS[n % SPARKS.length] ?? '✶'
  const state = `${spark} ${isWorking ? 'working…' : 'ready'}`
  const room = w - width(state) - 2
  const top = isVersionShown
    ? `${V}${state}  ${cut(`Claude Code v${data.version}`, room)}${R}`
    : `${V}${state}${job && room > 3 ? `  ${B}${cut(job, room)}` : ''}${R}`
  const who = `User: ${data.user} · ${data.home}${data.session ? ` · ${data.session}` : ''}`
  return [top, `${fg(247)}${cut(who, w)}${R}`, `${fg(243)}${cut(data.cwd, w)}${R}`]
}

// A short title for the session's main job, from the person's prompts so far.
async function retitle($: EngineInterface, prompts: readonly string[]): Promise<void> {
  if (prompts.length === 0) {
    return
  }
  const r = await $.model.complete({
    model: 'haiku',
    maxTokens: 30,
    system: 'You name the main job of a coding session in 2 to 5 words, Title Case, no quotes, no punctuation at the end. Reply with the title only.',
    prompt: `The person's requests so far, oldest first:\n${prompts.map(p => `- ${p.slice(0, 300)}`).join('\n')}`,
  }).catch(() => null)
  if (r !== null && r.isAnswered) {
    const t = r.text.trim().split('\n')[0]?.replace(/^["']|["'.]$/g, '').slice(0, 40) ?? ''
    if (t !== '') {
      await update($, title, () => t)
    }
  }
}

// A message shown in the header for 6 seconds, in place of its usual lines.
let noteTimer: { cancel(): void } | null = null
async function say($: EngineInterface, text: string): Promise<void> {
  stop(noteTimer)
  await update($, note, () => text)
  noteTimer = $.clock.after(6000, () => void update($, note, () => null))
}

// Runs a button's action; a failure is said in the header and kept for /info.
let lastError = ''
async function safely($: EngineInterface, what: string, run: () => Promise<void>): Promise<void> {
  try {
    await run()
  } catch (err) {
    lastError = `${what}: ${err instanceof Error ? err.message : String(err)}`
    $.ui.toast(`hud ${lastError}`, { place: 'bar', key: 'error', timeoutMs: 15000 })
  }
}

async function act($: EngineInterface, key: string): Promise<void> {
  if (key === 'version') await showVersionFor($)
  else if (key === 'title') await renameTitle($)
  else if (key === 'stop') await stopTurn($)
  else if (key === 'compact') await compact($)
  else if (key === 'colour') await openColours($)
  else if (key === 'made') await openMade($)
  else if (key === 'keys') await toggleKeys($)
  else await closeMenu($)
}

// Title: the header asks "New job title?" in big letters, and the bottom line offers
// Auto (Claude names it) and Type (the prompt takes "/title ", the person types the rest).
// No dialog: a dialog hides the footer, and the header with it.
async function renameTitle($: EngineInterface): Promise<void> {
  await closeMenu($)
  await update($, titleMode, () => true)
  stop(closeTimer)
  closeTimer = $.clock.after(30000, () => void closeMenu($))
}

async function followTitle($: EngineInterface, text: string): Promise<void> {
  const words = text.startsWith('/title ') ? text.slice(7) : null
  if (words !== (await read($, typedTitle))) {
    await update($, typedTitle, () => words)
  }
}

// Reads Claude's finished reply: if it asks the person to do something, the header says so.
async function readCallout($: EngineInterface, answer: string): Promise<void> {
  const r = await $.model.complete({
    model: 'haiku',
    maxTokens: 80,
    system: 'You read the end of a coding assistant\'s reply. If it asks the reader to do something themselves (upload, run, tap, check, answer, choose), reply with one line of JSON: {"label": "<2 to 4 words, imperative, at most 24 characters, e.g. Upload the files>", "detail": "<what to do, at most 80 characters>"}. Otherwise reply NONE.',
    prompt: answer.slice(-2500),
  }).catch(() => null)
  if (r === null || !r.isAnswered) return
  const json = /\{[\s\S]*\}/.exec(r.text)?.[0]
  if (json === undefined) return
  try {
    const v = JSON.parse(json) as { label?: unknown; detail?: unknown }
    if (typeof v.label === 'string' && v.label.trim() !== '') {
      const label = Array.from(v.label.trim()).slice(0, 24).join('')
      const detail = typeof v.detail === 'string' ? v.detail.trim().slice(0, 120) : ''
      await update($, callout, () => ({ label, detail }))
    }
  } catch {
    // not JSON: nothing to say
  }
}

async function autoTitle($: EngineInterface): Promise<void> {
  await closeMenu($)
  await say($, 'Picking a new job title…')
  await retitle($, recentPrompts)
}

async function typeTitle($: EngineInterface): Promise<void> {
  await closeMenu($)
  await $.prompt.fill({ text: '/title ' }).catch(() => undefined)
}

// The ••• button opens the menu, or closes the one open. The options are buttons on the bottom
// line (the one row that takes a tap) and boxes beside the mascot; a tap runs one at once.
// A menu left alone closes after MENU_MS.
let closeTimer: { cancel(): void } | null = null
// Stops a timer; one that already fired, or cannot be stopped, is let be.
function stop(timer: { cancel(): void } | null): void {
  try {
    timer?.cancel()
  } catch {
    // nothing to stop
  }
}
function armClose($: EngineInterface): void {
  stop(closeTimer)
  closeTimer = $.clock.after(MENU_MS, () => void closeMenu($))
}

// ⌨ Keys: the tap buttons off or on, kept for the next sessions too.
async function toggleKeys($: EngineInterface): Promise<void> {
  const on = !(await read($, keysOn))
  await update($, keysOn, () => on)
  await $.store.set('keysOn', on ? '1' : '0').catch(() => undefined)
  await closeMenu($)
  $.ui.toast(on ? 'Tap buttons on' : 'Tap buttons off', { place: 'bar', key: 'keys', timeoutMs: 3000 })
}

async function tapMenu($: EngineInterface): Promise<void> {
  if ((await read($, buttonsShown)) || (await read($, colourMenu)) || (await read($, madeView)) >= 0 || (await read($, titleMode))) {
    await closeMenu($)
    return
  }
  await update($, buttonsShown, () => true)
  armClose($)
}

async function openColours($: EngineInterface): Promise<void> {
  await update($, colourMenu, () => true)
  armClose($)
}

async function pickColour($: EngineInterface, index: number): Promise<void> {
  await update($, colour, () => index)
  await $.store.set('colour', index).catch(() => undefined)
  await closeMenu($)
}

// The artifacts of the session: files Claude wrote or edited, and pages it published.
async function openMade($: EngineInterface): Promise<void> {
  const count = (await read($, made)).length
  await update($, buttonsShown, () => false)
  await update($, madeView, () => Math.max(count - 1, 0))
  stop(closeTimer)
  closeTimer = $.clock.after(60000, () => void closeMenu($))
}

async function moveMade($: EngineInterface, by: number): Promise<void> {
  await update($, copied, () => null)
  const count = (await read($, made)).length
  if (count > 0) await update($, madeView, v => (v + by + count) % count)
  stop(closeTimer)
  closeTimer = $.clock.after(60000, () => void closeMenu($))
}

async function copyMade($: EngineInterface, surface: RenderSurface): Promise<void> {
  const item = (await read($, made))[await read($, madeView)]
  if (item === undefined) return
  const r = await $.ui.copy({ text: item.link, surface }).catch(() => null)
  const what = item.kind === 'text' ? `text (${width(item.link)} characters)` : item.link
  const isCopied = r?.isCopied === true
  const why = r !== null && !r.isCopied ? ` (${r.reason})` : ''
  // The button itself answers, a toast repeats it, and the header keeps the line after the menu closes.
  await update($, copied, () => (isCopied ? 'ok' : 'fail'))
  $.ui.toast(
    isCopied
      ? `✓ Copied to clipboard: ${item.kind === 'text' ? `${width(item.link)} characters` : item.link}`
      : `✗ Not copied${why}. ${item.kind === 'text' ? 'Select it in the chat instead.' : item.link}`,
    { timeoutMs: 5000 },
  )
  await say($, isCopied ? `Copied: ${what}` : `Could not copy here${why}. ${item.kind === 'text' ? 'Select it in the chat instead.' : item.link}`)
  stop(closeTimer)
  closeTimer = $.clock.after(3000, () => void closeMenu($))
}

// The code blocks of a reply (commands, config, text to paste), each one an item to copy.
function codeBlocks(answer: string): Made[] {
  const found: Made[] = []
  for (const m of answer.matchAll(/```[^\n]*\n([\s\S]*?)```/g)) {
    const text = (m[1] ?? '').replace(/\n$/, '')
    if (text.trim() === '' || text.length > 8000) continue
    const first = text.split('\n').find(line => line.trim() !== '')?.trim() ?? ''
    found.push({ kind: 'text', label: Array.from(first).slice(0, 60).join(''), link: text, tidy: first })
  }
  return found
}

function remember(list: Made[], item: Made): Made[] {
  return [...list.filter(m => m.link !== item.link), item].slice(-40)
}

async function closeMenu($: EngineInterface): Promise<void> {
  stop(closeTimer)
  closeTimer = null
  await update($, buttonsShown, () => false)
  await update($, colourMenu, () => false)
  await update($, madeView, () => -1)
  await update($, titleMode, () => false)
  await update($, copied, () => null)
}

async function showVersionFor($: EngineInterface): Promise<void> {
  await closeMenu($)
  await update($, showVersion, () => true)
  $.clock.after(8000, () => update($, showVersion, () => false))
}

let recentPrompts: string[] = []
// What Claude Code itself would draw on the bottom line, for /info.
let engineHint = ''
// The main loop's running turn, for the stop button.
let runningTurn: string | null = null

async function stopTurn($: EngineInterface): Promise<void> {
  await closeMenu($)
  if (runningTurn === null) {
    await say($, 'Nothing is running.')
    return
  }
  await say($, 'Stopping Claude…')
  await $.turn.abort({ turnId: runningTurn }).catch(() => undefined)
}

async function compact($: EngineInterface): Promise<void> {
  await closeMenu($)
  await say($, 'Compacting the conversation…')
  await $.session.compact({}).catch(() => undefined)
}

// The folder line follows Claude's working folder as it moves.
async function refreshCwd($: EngineInterface): Promise<void> {
  const cwd = await $.session.cwd().catch(() => null)
  const data = await read($, info)
  if (cwd !== null && data !== null && data.path !== cwd) {
    await update($, info, d => (d === null ? d : { ...d, path: cwd, cwd: tidy(cwd, d.home) }))
  }
}

export const register: Register = (on, options) => {
  // The tap buttons (keys-hooks.tsx): the same plugin, one hooks module.
  registerKeys(on, options)

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    const { version } = await $.session.version()
    const cwd = await $.session.cwd()
    const who = await $.process
      .run(['sh', '-c', 'id -un; printf "%s\\n" "$HOME"; [ -n "$TMUX" ] && tmux display-message -p "#S" 2>/dev/null'], { timeoutMs: 5000 })
      .catch(() => null)
    // The session's name: the tmux session it runs in, where there is one.
    const [user = '?', home = '', session = ''] = (who?.stdout ?? '').split('\n')
    await update($, info, () => ({ version, cwd: tidy(cwd, home), path: cwd, user, home, session: session.trim() }))
    const keys = await $.store.get('keysOn').catch(() => null)
    await update($, keysOn, () => keys !== '0')
    await keysSessionStart($)
    const now = await $.session.usage().catch(() => null)
    if (now !== null) {
      await update($, usage, () => toUsage(now.context, now.rateLimits, now.cost))
    }
    // After a reload, pick up the person's earlier prompts for the title.
    const rows = await $.session.messages().catch(() => null)
    if (rows !== null && !('deny' in rows)) {
      recentPrompts = rows.filter(m => m.role === 'user' && m.text.trim() !== '').map(m => m.text.trim()).slice(-8)
      if ((await read($, title)) === null) {
        void retitle($, recentPrompts)
      }
    }
    await update($, buttonsShown, () => false)
    await update($, colourMenu, () => false)
    await update($, madeView, () => -1)
    await update($, titleMode, () => false)
    await update($, typedTitle, () => null)
    await update($, note, () => null)
    const saved = Number(await $.store.get('colour').catch(() => 0))
    await update($, colour, () => (saved >= 0 && saved < PALETTE.length ? saved : 0))
    await $.command.register({ name: 'title', description: 'Set the job title in the header; with nothing after it, Claude names the job' })
    await $.command.register({ name: 'info', description: 'Show the Claude Code version in the header for a few seconds' })
    $.clock.every(450, () => update($, frame, n => (n + 1) % (SCRIPT.length * SPARKS.length)))
    $.clock.every(2000, () => void refreshCwd($))
    void readRate($)

    return result
  })

  // Remember the main loop's running turn, so the stop button can end it.
  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      runningTurn = e.turnId
      await keysTurnStart($, e.turnId)
    }
    return next(e)
  })
  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) {
      await keysTurnComplete($, e.answer)
      runningTurn = null
      pending = null
      if (e.reason !== 'refusal' && !e.isAborted && e.answer.trim() !== '') {
        void readCallout($, e.answer)
        const texts = codeBlocks(e.answer)
        if (texts.length > 0) {
          await update($, made, list => texts.reduce(remember, list))
        }
      }
    }
    return next(e)
  })

  // Once a call is answered and has run, its question leaves the header.
  on('tool.call', async ($, e, next) => {
    const result = await next(e)
    if (!('deny' in result && result.deny !== undefined) && result.isError !== true) {
      // Claude Code 2.1.339 puts a call's fields on the event itself; earlier builds had them in e.input.
      const input = ('input' in e && typeof e.input === 'object' && e.input !== null ? e.input : e) as unknown as Record<string, unknown>
      const path = input.file_path ?? input.notebook_path
      if ((e.tool === 'Write' || e.tool === 'Edit' || e.tool === 'NotebookEdit') && typeof path === 'string') {
        const data = await read($, info)
        await update($, made, list => remember(list, { kind: 'file', label: path.split('/').pop() ?? path, link: path, tidy: data ? tidy(path, data.home) : path }))
      } else if (e.tool.startsWith('mcp__')) {
        const url = /https:\/\/claude\.ai\/[^\s"'\\)<>]+/.exec(JSON.stringify(result.result ?? ''))?.[0]
        if (url !== undefined) {
          const name = typeof input.title === 'string' ? input.title : typeof input.artifact_title === 'string' ? input.artifact_title : 'published page'
          await update($, made, list => remember(list, { kind: 'page', label: name, link: url, tidy: url }))
        }
      }
    }
    if (pending !== null && pending.id === e.tool_use_id) {
      pending = null
    }
    return result
  })

  // Keep the usage figures current as the engine measures them.
  on('session.measure', async ($, e, next) => {
    await update($, usage, () => toUsage(e.context, e.rateLimits, e.cost))
    return next(e)
  })

  // Each prompt the person types: remember it, and name the job on the 1st and every 4th.
  on('prompt.submit', async ($, e, next) => {
    pending = null
    await update($, callout, () => null)
    if (e.origin.kind === 'composer' && e.text.trim() !== '' && !e.text.startsWith('/')) {
      recentPrompts = [...recentPrompts, e.text.trim()].slice(-8)
      if ((await read($, title)) === null || recentPrompts.length % 4 === 0) {
        void retitle($, recentPrompts)
      }
    }
    return next(e)
  })

  // While the prompt starts with "/title ", the header shows what follows it as it is typed.
  on('prompt.edit', async ($, e, next) => {
    const box = await next(e)
    await followTitle($, box.text)
    await keysPromptEdit($, box.text)
    return box
  })
  on('prompt.change', async ($, e, next) => {
    await followTitle($, e.text)
    const r = await next(e)
    await keysPromptChange($, e.text, e.origin.kind)
    return r
  })

  // /title <words>: the header's job title; /title alone lets Claude name the job.
  on('command.run', { command: 'title' }, async ($, e) => {
    await update($, typedTitle, () => null)
    const words = e.args.trim().slice(0, 40)
    if (words === '') {
      await retitle($, recentPrompts)
      return { text: 'Claude named the job.' }
    }
    await update($, title, () => words)
    return { text: `Job title: ${words}` }
  })

  // /info: the version, in the reply and in the header for 8 seconds.
  on('command.run', { command: 'info' }, async $ => {
    const data = await read($, info)
    await showVersionFor($)
    return { text: [data === null ? 'Version not read yet.' : `Claude Code v${data.version} · ${data.user} · ${data.cwd}`, `bottom line: ${engineHint}`, lastError === '' ? 'no button error' : `last button error: ${lastError}`].join('\n') }
  })

  // Claude Code asks the person to allow a call: the header says so while it waits.
  on('ui.render', { component: 'Ask' }, async ($, e, next) => {
    const why = e.props.reason !== undefined ? ` · ${e.props.reason}` : ''
    const ask: Pending = {
      id: e.props.tool_use_id,
      heading: 'Claude needs your permission',
      label: shortLabel(`Allow ${e.props.tool.replace(/^mcp__.+__/, '')}?`, 'Allow?'),
      detail: describeCall(e.props.tool, e.props.input) + why,
    }
    showPending($, ask)
    const beneath = await next(e)
    if (e.surface !== 'terminal') {
      return beneath
    }
    await useColour($)
    const q = questionRows(ask, e.viewport?.columns ?? 80)
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box key="question" flexDirection="column">
        {q.art.map((row, i) => (
          <Text key={`q${i}`}>
            <Text color={MAIN}>{row + ' '.repeat(GAP)}</Text>
            {i === 0 ? (
              <Text bold inverse color={MAIN}>{q.label}</Text>
            ) : (
              <Text color={MAIN}>{q.side[i] ?? ''}</Text>
            )}
          </Text>
        ))}
        {beneath}
      </Box>
    )
  })

  // A question from Claude: the header shows it, and so does the space above the dialog.
  on('ui.render', { component: 'AskUserQuestion' }, async ($, e, next) => {
    const first = e.props.questions[0] as { question?: unknown; header?: unknown } | undefined
    const text = typeof first?.question === 'string' ? first.question : 'Answer the question below.'
    const chip = typeof first?.header === 'string' ? first.header : 'Question'
    const ask: Pending = { id: e.props.tool_use_id ?? 'question', heading: 'Claude asks you', label: shortLabel(`${chip}?`, 'Question?'), detail: text }
    showPending($, ask)
    const beneath = await next(e)
    if (e.surface !== 'terminal') {
      return beneath
    }
    await useColour($)
    const q = questionRows(ask, e.viewport?.columns ?? 80)
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box key="question" flexDirection="column">
        {q.art.map((row, i) => (
          <Text key={`q${i}`}>
            <Text color={MAIN}>{row + ' '.repeat(GAP)}</Text>
            {i === 0 ? (
              <Text bold inverse color={MAIN}>{q.label}</Text>
            ) : (
              <Text color={MAIN}>{q.side[i] ?? ''}</Text>
            )}
          </Text>
        ))}
        {beneath}
      </Box>
    )
  })

  // The header: the mascot, and beside it the 3 lines of the moment, under the prompt.
  on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
    if (e.props.maxRows < 1 || e.props.isManaged || (await read($, info)) === null) {
      return next(e)
    }
    await useColour($)
    const n = await read($, frame)
    const art = mascot(n)
    const room = (await read($, keysOn)) ? RIGHT_ROOM : 0
    const side = await sideLines($, n, Math.max(e.props.columns - SPACE - GAP - 1 - room, 10), e.props.isWorking)
    // With fewer than 3 rows to spare (a dialog may take them), the header keeps what fits.
    const rows = art.map((row, i) => `${V}${row}${R}${' '.repeat(GAP)}${side[i] ?? ''}${R}`)
    const text = rows.slice(0, Math.min(e.props.maxRows, 3)).join('\n')
    const own = e.props.text
    return next({ ...e, props: { ...e.props, text: own ? `${text}\n${own}` : text } })
  })

  // The bottom line, after Claude Code's "⏵⏵ auto mode on": the usage figures, and ••• at the
  // right edge; an open menu's options take the usage figures' place. Colours are given as
  // 256-colour indexes: this terminal draws hex colours wrong.
  on('ui.render', { component: 'PromptHint' }, async ($, e, next) => {
    if (e.surface !== 'terminal') {
      return next(e)
    }
    engineHint = JSON.stringify({ hint: e.props.hint, tail: e.props.tail ?? null, viewport: e.viewport ?? null })
    // Claude Code puts "  ⏵⏵ auto mode on" and a " · " before this line's own part: leave them
    // their room, or the " · " is pushed onto a row of its own under the line.
    const rowWidth = Math.max((e.viewport?.columns ?? 80) - 21, 20)
    await useColour($)
    const { Box, Button, Text } = $.ui.resolve(e)
    const u = await read($, usage)
    const usageRow = (
      <Box key="usage" flexGrow={1} flexShrink={1}>
        <Text color={MAIN_HALF} wrap="truncate-end">{`  ${usageLine(u)}`}</Text>
      </Box>
    )
    const isMain = await read($, buttonsShown)
    const isColours = await read($, colourMenu)
    const isMade = (await read($, madeView)) >= 0
    const isTitle = await read($, titleMode)
    const copyState = await read($, copied)
    const keysAreOn = await read($, keysOn)
    let left = usageRow
    if (isTitle) {
      left = (
        <Box key="title" flexDirection="row" flexGrow={1} flexShrink={1}>
          <Button key="auto" plain onPress={() => void safely($, 'autoTitle', () => autoTitle($))}>
            <Text bold color={MAIN}>{' ✦ Auto '}</Text>
          </Button>
          <Text key="s-auto">{'  '}</Text>
          <Button key="type" plain onPress={() => void safely($, 'typeTitle', () => typeTitle($))}>
            <Text bold color={MAIN}>{' ⌨ Type '}</Text>
          </Button>
        </Box>
      )
    } else if (isMade) {
      const nav = [
        { key: 'prev', label: '◀ Prev', press: () => void safely($, 'moveMade', () => moveMade($, -1)) },
        { key: 'next', label: '▶ Next', press: () => void safely($, 'moveMade', () => moveMade($, 1)) },
      ]
      left = (
        <Box key="made" flexDirection="row" flexGrow={1} flexShrink={1}>
          {nav.map(b => (
            <Box key={`m-${b.key}`} flexDirection="row">
              <Button key={b.key} plain onPress={b.press}>
                <Text bold color={MAIN}>{b.label}</Text>
              </Button>
              <Text key={`s-${b.key}`}>{' '}</Text>
            </Box>
          ))}
          <Button key="copy" plain onPress={press => void safely($, 'copyMade', () => copyMade($, press.surface))}>
            <Text bold color={copyState === 'fail' ? 'red' : copyState === 'ok' ? 'green' : MAIN}>
              {copyState === 'ok' ? '✓ Copied  ' : copyState === 'fail' ? '✗ Not copied  ' : '⧉ Copy  '}
            </Text>
          </Button>
        </Box>
      )
    } else if (isColours) {
      left = (
        <Box key="colours" flexDirection="row" flexGrow={1} flexShrink={1}>
          <Text key="pad">{'  '}</Text>
          {PALETTE.map((p, i) => (
            <Box key={`c-${p.name}`} flexDirection="row">
              <Button key={`colour-${p.name}`} plain onPress={() => void safely($, 'pickColour', () => pickColour($, i))}>
                <Text color={`ansi256(${p.fg})`}>{'███'}</Text>
              </Button>
              <Text key={`s-${p.name}`}> </Text>
            </Box>
          ))}
        </Box>
      )
    } else if (isMain) {
      left = (
        <Box key="options" flexDirection="row" flexGrow={1} flexShrink={1}>
          {MENU.map(item => (
            <Box key={`o-${item.key}`} flexDirection="row">
              <Button key={item.key} plain onPress={() => void safely($, 'act', () => act($, item.key))}>
                <Text bold color={MAIN} dimColor={(item.key === 'stop' && !e.props.isWorking) || (item.key === 'keys' && !keysAreOn)}>{item.label}</Text>
              </Button>
              <Text key={`s-${item.key}`}> </Text>
            </Box>
          ))}
        </Box>
      )
    }
    // The button: the dots alone, in the main colour, on no background.
    const face = isMain || isColours || isMade || isTitle ? '✕' : '•••'
    return (
      <Box key="hint" flexDirection="row" width={rowWidth}>
        {left}
        <Box key="button" flexShrink={0} width={BUTTON}>
          <Button key="menu" plain onPress={() => void safely($, 'tapMenu', () => tapMenu($))}>
            <Text backgroundColor="ansi256(234)" wrap="clip">
              <Text color="ansi256(244)">│</Text>
              <Text bold color={MAIN}>{centre(face, BUTTON - 2)}</Text>
              <Text color="ansi256(244)">│</Text>
            </Text>
          </Button>
        </Box>
      </Box>
    )
  })
}
