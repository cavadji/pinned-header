import { expect, test } from 'claude-code/testing'

declare const setTimeout: (f: () => void, ms: number) => unknown

const band = (isWorking: boolean) =>
  ({
    plugin: 'hud',
    component: 'AbovePrompt',
    surface: 'terminal',
    props: {
      hasSurvey: false,
      isCollapsed: false,
      isWorking,
      maxRows: 6,
      bodyColumns: 50,
      scroll: { offset: 0, bodyRows: 6 },
      view: {},
    },
  }) as const

test('idle with nothing typed: no buttons', async $ => {
  const ui = await $.ui.mount(band(false))
  expect(await ui.find({ type: 'Button' })).toBeUndefined()
  await ui.unmount()
})

test('a draft shows only the arrows', async ($, on) => {
  on('prompt.change', (_, e) => ({ text: e.text, cursor: e.cursor }))
  await ($.prompt as unknown as { change: (e: unknown) => Promise<unknown> }).change({ text: 'hello', cursor: 5, origin: { kind: 'composer' } })
  const ui = await $.ui.mount(band(false))
  expect(await ui.find({ key: 'left' })).toBeDefined()
  expect(await ui.find({ key: 'right' })).toBeDefined()
  expect(await ui.find({ key: 'send' })).toBeUndefined()
  expect(await ui.find({ key: 'clear' })).toBeUndefined()
  await ui.unmount()
})

test('a running turn shows only Stop, which aborts it', async ($, on) => {
  const aborted: string[] = []
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.abort', (_, e) => {
    aborted.push(e.turnId)
    return { value: undefined }
  })

  await $.turn.start({ text: 'go', turnId: 't1' })
  const ui = await $.ui.mount(band(true))
  expect(await ui.find({ key: 'send' })).toBeUndefined()
  await ui.press({ key: 'stop' })
  expect(aborted).toEqual(['t1'])
  await ui.unmount()
})

test('an answer without code: no Copy', async ($, on) => {
  on('turn.complete', (_, e) => ({ text: e.answer }))
  await $.turn.complete({ answer: 'just words', durationMs: 5, isAborted: false, turnId: 't3', reason: 'answer' })
  const ui = await $.ui.mount(band(false))
  expect(await ui.find({ key: 'copy' })).toBeUndefined()
  await ui.unmount()
})

test('after an answer with code: Copy copies the code, gone once copied', async ($, on) => {
  const copied: string[] = []
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('ui.copy', (_, e) => {
    copied.push(e.text)
    return { value: { isCopied: true } }
  })
  on('ui.toast', () => ({ value: undefined }))

  await $.turn.complete({ answer: 'Run this:\n\n`ls -la`\n\nThen tell me.', durationMs: 5, isAborted: false, turnId: 't2', reason: 'answer' })
  const ui = await $.ui.mount(band(false))
  await ui.press({ key: 'copy' })
  expect(copied).toEqual(['ls -la'])
  expect(await ui.find({ key: 'copy' })).toBeUndefined()
  await ui.unmount()
})

const ASK = {
  session_id: 's',
  transcript_path: '/t',
  cwd: '/',
  hook_event_name: 'PermissionRequest',
  tool_name: 'Bash',
  tool_input: { command: 'rm -rf build' },
} as const

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const stubWaiting = (on: any) => {
  on('clock.now', () => ({ value: 1000 }))
  on('process.run', () =>
    new Promise(res => setTimeout(() => res({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }), 5)),
  )
  on('classic.PermissionRequest', () => ({}))
}

for (const [key, behavior] of [['yes', 'allow'], ['no', 'deny']] as const) {
  test(`a permission ask shows Yes / No; ${key} answers ${behavior}`, async ($, on) => {
    stubWaiting(on)
    const asked = $.classic.PermissionRequest(ASK)
    const ui = await $.ui.mount(band(true))
    for (let i = 0; i < 50 && !(await ui.find({ key })); i++) await ui.advance(10)
    expect((await ui.find({ type: 'Text', text: /rm -rf build/ }))?.text).toContain('Bash')
    await ui.press({ key })
    const r = await asked
    expect(r.decision?.behavior).toBe(behavior)
    expect(await ui.find({ key: 'yes' })).toBeUndefined()
    await ui.unmount()
  })
}

test('no tap within the wait: the normal dialog decides', async ($, on) => {
  let t = 0
  on('clock.now', () => ({ value: (t += 60_000) }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('classic.PermissionRequest', () => ({}))
  const r = await $.classic.PermissionRequest(ASK)
  expect(r.decision).toBeUndefined()
})

const QUESTIONS = [
  {
    question: 'Which color?',
    header: 'Color',
    multiSelect: false,
    options: [
      { label: 'Red', description: 'warm' },
      { label: 'Blue', description: 'cool' },
    ],
  },
  {
    question: 'Which extras?',
    header: 'Extras',
    multiSelect: true,
    options: [
      { label: 'Cheese', description: '' },
      { label: 'Ham', description: '' },
      { label: 'Olives', description: '' },
    ],
  },
]

const until = async (ui: { find: (q: { key: string }) => Promise<unknown>; advance: (ms: number) => Promise<void> }, key: string) => {
  for (let i = 0; i < 100 && !(await ui.find({ key })); i++) await ui.advance(10)
}

test('option questions: tap answers, the dialog never opens', async ($, on) => {
  stubWaiting(on)
  let dialog = 0
  on('tool.call', () => {
    dialog++
    return { result: {} }
  })
  const asked = $.tool.call({ tool: 'AskUserQuestion', questions: QUESTIONS } as never)
  const ui = await $.ui.mount(band(true))
  await until(ui, 'opt:1')
  expect((await ui.find({ type: 'Text', text: /Which color/ }))?.text).toContain('1/2')
  await ui.press({ key: 'opt:1' })
  await until(ui, 'done')
  await ui.press({ key: 'opt:0' })
  await ui.press({ key: 'opt:2' })
  await ui.press({ key: 'done' })
  const r = (await asked) as { text?: string; result?: { answers?: Record<string, string> } }
  expect(r.result?.answers).toEqual({ 'Which color?': 'Blue', 'Which extras?': 'Cheese, Olives' })
  expect(r.text).toContain('"Which color?"="Blue"')
  expect(dialog).toBe(0)
  expect(await ui.find({ key: 'opt:0' })).toBeUndefined()
  await ui.unmount()
})

test('Type… hands the question to the normal dialog', async ($, on) => {
  stubWaiting(on)
  let dialog = 0
  on('tool.call', () => {
    dialog++
    return { result: {}, text: 'from dialog' }
  })
  const asked = $.tool.call({ tool: 'AskUserQuestion', questions: QUESTIONS.slice(0, 1) } as never)
  const ui = await $.ui.mount(band(true))
  await until(ui, 'type')
  await ui.press({ key: 'type' })
  const r = (await asked) as { text?: string }
  expect(dialog).toBe(1)
  expect(r.text).toBe('from dialog')
  await ui.unmount()
})

const beside = (floatRows: number) =>
  ({
    plugin: 'hud',
    component: 'BesidePrompt',
    surface: 'terminal',
    props: { maxColumns: 20, floatRows, floatColumns: 60, isWorking: false, view: {} },
  }) as const

test('overlay: big arrows at the right edge; the band leaves them', async ($, on) => {
  on('prompt.change', (_, e) => ({ text: e.text, cursor: e.cursor }))
  await ($.prompt as unknown as { change: (e: unknown) => Promise<unknown> }).change({ text: 'hi', cursor: 2, origin: { kind: 'composer' } })
  const ui = await $.ui.mount(beside(20))
  const drawn = JSON.stringify(await ui.drawn())
  expect(drawn).toContain('◀')
  expect(drawn).toContain('"rowsPerButton":3')
  const bandUi = await $.ui.mount(band(false))
  for (let i = 0; i < 20 && (await bandUi.find({ key: 'left' })); i++) await bandUi.advance(10)
  expect(await bandUi.find({ key: 'left' })).toBeUndefined()
  await bandUi.unmount()
  await ui.unmount()
})

test('overlay with no room: the band keeps the buttons', { options: { placement: 'right' } }, async ($, on) => {
  on('prompt.change', (_, e) => ({ text: e.text, cursor: e.cursor }))
  await ($.prompt as unknown as { change: (e: unknown) => Promise<unknown> }).change({
    text: 'hi',
    cursor: 2,
    origin: { kind: 'composer' },
  })
  const ui = await $.ui.mount(beside(0))
  expect(JSON.stringify(await ui.drawn())).not.toContain('◀')
  const bandUi = await $.ui.mount(band(false))
  expect(await bandUi.find({ key: 'left' })).toBeDefined()
  await bandUi.unmount()
  await ui.unmount()
})

test('arrows move the cursor; there is no Hide button', async ($, on) => {
  let box = { text: 'abc', cursor: 3 }
  on('prompt.change', (_, e) => ({ text: e.text, cursor: e.cursor }))
  on('prompt.read', () => ({ value: box }))
  on('prompt.fill', (_, e) => {
    box = { text: e.text, cursor: e.cursor ?? e.text.length }
    return { isFilled: true }
  })
  await ($.prompt as unknown as { change: (e: unknown) => Promise<unknown> }).change({
    text: 'abc',
    cursor: 3,
    origin: { kind: 'composer' },
  })
  const ui = await $.ui.mount(beside(20))
  // Row 0 (y 0-2) holds the arrows, each half the width.
  const tap = async (x: number, y: number) => {
    await ui.pointer({ type: 'down', x, y, button: 'left' })
    await ui.pointer({ type: 'up', x, y, button: 'left' })
    await ui.advance(20)
  }
  // ◀ ▶ share the first row: ◀ at x 0-8, ▶ at x 9-17.
  await tap(6, 1)
  await tap(6, 1)
  expect(box.cursor).toBe(1)
  await tap(10, 1)
  expect(box.cursor).toBe(2)
  expect(JSON.stringify(await ui.drawn())).not.toContain('Hide')
  await ui.unmount()
})


test('band drawn first: it gives the buttons up once the overlay draws them', async ($, on) => {
  on('prompt.change', (_, e) => ({ text: e.text, cursor: e.cursor }))
  await ($.prompt as unknown as { change: (e: unknown) => Promise<unknown> }).change({
    text: 'hi',
    cursor: 2,
    origin: { kind: 'composer' },
  })
  const bandUi = await $.ui.mount(band(false))
  expect(await bandUi.find({ key: 'left' })).toBeDefined()
  const ui = await $.ui.mount(beside(20))
  for (let i = 0; i < 20 && (await bandUi.find({ key: 'left' })); i++) await bandUi.advance(10)
  expect(await bandUi.find({ key: 'left' })).toBeUndefined()
  expect(JSON.stringify(await ui.drawn())).toContain('◀')
  await ui.unmount()
  await bandUi.unmount()
})

test('setting placement=band: no overlay, the band has the buttons', { options: { placement: 'band' } }, async ($, on) => {
  on('prompt.change', (_, e) => ({ text: e.text, cursor: e.cursor }))
  await ($.prompt as unknown as { change: (e: unknown) => Promise<unknown> }).change({
    text: 'hi',
    cursor: 2,
    origin: { kind: 'composer' },
  })
  const ui = await $.ui.mount(beside(20))
  expect(JSON.stringify(await ui.drawn())).not.toContain('◀')
  const bandUi = await $.ui.mount(band(false))
  expect(await bandUi.find({ key: 'left' })).toBeDefined()
  expect(await bandUi.find({ key: 'left' })).toBeDefined()
  await bandUi.unmount()
  await ui.unmount()
})

test('setting permissionButtons=false: the normal dialog asks', { options: { permissionButtons: false } }, async ($, on) => {
  let beneath = 0
  on('classic.PermissionRequest', () => {
    beneath++
    return {}
  })
  const r = await $.classic.PermissionRequest(ASK)
  expect(beneath).toBe(1)
  expect(r.decision).toBeUndefined()
})

test('/quick-keys shows the settings', { options: { placement: 'band', size: 'small' } }, async ($, on) => {
  on('command.run', () => ({ text: 'engine' }))
  const r = (await $.command.run({ command: 'keys', args: '' } as never)) as { text?: string }
  expect(r.text).toContain('placement: band')
  expect(r.text).toContain('size: small')
})

test('a question: numbers on the right, the options listed in the band', async ($, on) => {
  stubWaiting(on)
  on('tool.call', () => ({ result: {} }))
  const first = QUESTIONS[0]!
  const three = [{ ...first, options: [...first.options, { label: 'Green', description: '' }] }]
  const asked = $.tool.call({ tool: 'AskUserQuestion', questions: three } as never)
  const bandUi = await $.ui.mount(band(true))
  await until(bandUi, 'opt:1')
  // Rows [1 2] [3] 3 high and a thin [⌨]: 7 rows, in 8 rows of room.
  const ui = await $.ui.mount(beside(8))
  const drawn = JSON.stringify(await ui.drawn())
  expect(drawn).toContain('"label":"3"')
  expect(drawn).toContain('"label":"⌨"')
  expect(drawn).not.toContain('Green')
  for (let i = 0; i < 20 && (await bandUi.find({ key: 'opt:1' })); i++) await bandUi.advance(10)
  expect(await bandUi.find({ key: 'opt:1' })).toBeUndefined()
  // The question and what each number stands for stay in the band.
  expect((await bandUi.find({ type: 'Text', text: /Which color/ }))?.text).toBeDefined()
  expect((await bandUi.find({ type: 'Text', text: /3\. Green/ }))?.text).toBe('3. Green')
  // Row 0 is "1 | 2", 18 columns: column 12 is 2 (Blue).
  await ui.pointer({ type: 'down', x: 12, y: 1, button: 'left' })
  await ui.pointer({ type: 'up', x: 12, y: 1, button: 'left' })
  const r = (await asked) as { result?: { answers?: Record<string, string> } }
  expect(r.result?.answers).toEqual({ 'Which color?': 'Blue' })
  await ui.unmount()
  await bandUi.unmount()
})

test('/quick-keys reports the room at the right edge', async ($, on) => {
  on('command.run', () => ({ text: 'engine' }))
  const ui = await $.ui.mount(beside(8))
  await ui.unmount()
  const r = (await $.command.run({ command: 'keys', args: '' } as never)) as { text?: string }
  expect(r.text).toContain('right-edge room: 8 rows x 60 columns')
})

test('header: two buttons fit the free corner (18 columns)', { options: { placement: 'header' } }, async ($, on) => {
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('prompt.suggest', () => ({ isShown: true }))
  await $.turn.complete({ answer: '`ls`', durationMs: 5, isAborted: false, turnId: 't4', reason: 'answer' })
  await $.prompt.suggest({ text: 'go on' })
  const ui = await $.ui.mount(beside(20))
  const drawn = JSON.stringify(await ui.drawn())
  expect(drawn).toContain('Send')
  expect(drawn).toContain('Copy')
  expect(drawn).toContain('"width":18')
  expect(drawn).not.toContain('"width":32')
  await ui.unmount()
})

test('placement=header: over the header at the right, moved by headerOffset, two rows of big buttons', { options: { placement: 'header', headerOffset: -2 } }, async ($, on) => {
  on('prompt.change', (_, e) => ({ text: e.text, cursor: e.cursor }))
  await ($.prompt as unknown as { change: (e: unknown) => Promise<unknown> }).change({
    text: 'hi',
    cursor: 2,
    origin: { kind: 'composer' },
  })
  const ui = await $.ui.mount(beside(20))
  const drawn = JSON.stringify(await ui.drawn())
  expect(drawn).toContain('"bottom":-2')
  expect(drawn).not.toContain('"anchor"')
  expect(drawn).toContain('"rowsPerButton":3')
  expect(drawn).toContain('"height":7')
  expect(drawn).toContain('"heights":[3,3,1]')
  const bandUi = await $.ui.mount(band(false))
  expect(await bandUi.find({ key: 'left' })).toBeUndefined()
  await bandUi.unmount()
  await ui.unmount()
})

test('typing (prompt.edit) shows the arrows at once', async ($, on) => {
  on('prompt.edit', (_, e) => ({ text: e.text.slice(0, e.start) + e.inputText + e.text.slice(e.end), cursor: e.start + e.inputText.length }))
  await ($.prompt as unknown as { edit: (e: unknown) => Promise<unknown> }).edit({ origin: { kind: 'composer' }, text: '', cursor: 0, start: 0, end: 0, inputText: 'h' })
  const ui = await $.ui.mount(band(false))
  expect(await ui.find({ key: 'left' })).toBeDefined()
  await ui.unmount()
})

test('a dim suggestion: one Send tap submits it', async ($, on) => {
  const sent: string[] = []
  on('prompt.suggest', () => ({ isShown: true }))
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }))
  on('prompt.submit', (_, e) => {
    sent.push(e.text)
    return { text: e.text }
  })
  await $.prompt.suggest({ text: 'run the tests' })
  const ui = await $.ui.mount(band(false))
  await ui.press({ key: 'send-suggestion' })
  expect(sent).toEqual(['run the tests'])
  expect(await ui.find({ key: 'send-suggestion' })).toBeUndefined()
  await ui.unmount()
})

test('a suggestion comes back after typing and deleting', async ($, on) => {
  on('prompt.suggest', () => ({ isShown: true }))
  on('prompt.change', (_, e) => ({ text: e.text, cursor: e.cursor }))
  await $.prompt.suggest({ text: 'go on' })
  const change = ($.prompt as unknown as { change: (e: unknown) => Promise<unknown> }).change
  await change({ text: 'x', cursor: 1, origin: { kind: 'composer' } })
  const ui = await $.ui.mount(band(false))
  expect(await ui.find({ key: 'send-suggestion' })).toBeUndefined()
  await change({ text: '', cursor: 0, origin: { kind: 'composer' } })
  for (let i = 0; i < 20 && !(await ui.find({ key: 'send-suggestion' })); i++) await ui.advance(10)
  expect(await ui.find({ key: 'send-suggestion' })).toBeDefined()
  await ui.unmount()
})

test('only an up reaches the button (no down): it still taps', { options: { placement: 'header' } }, async ($, on) => {
  let box = { text: 'abc', cursor: 3 }
  on('prompt.change', (_, e) => ({ text: e.text, cursor: e.cursor }))
  on('prompt.read', () => ({ value: box }))
  on('prompt.fill', (_, e) => {
    box = { text: e.text, cursor: e.cursor ?? e.text.length }
    return { isFilled: true }
  })
  await ($.prompt as unknown as { change: (e: unknown) => Promise<unknown> }).change({ text: 'abc', cursor: 3, origin: { kind: 'composer' } })
  const ui = await $.ui.mount(beside(20))
  await ui.pointer({ type: 'up', x: 6, y: 1, button: 'left' })
  await ui.advance(20)
  await ui.pointer({ type: 'up', x: 6, y: 1, button: 'left' })
  await ui.advance(20)
  expect(box.cursor).toBe(1)
  await ui.unmount()
})

test('a suggested /command runs as a command', async ($, on) => {
  const ran: string[] = []
  on('prompt.suggest', () => ({ isShown: true }))
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }))
  on('command.run', (_, e) => {
    ran.push(`${e.command}|${e.args}`)
    return { text: '' }
  })
  await $.prompt.suggest({ text: '/quick-keys' })
  const ui = await $.ui.mount(band(false))
  await ui.press({ key: 'send-suggestion' })
  expect(ran).toEqual(['quick-keys|'])
  await ui.unmount()
})

test('word jumps, and quick arrow taps go 1, 1, 3, 3, 5', { options: { placement: 'header' } }, async ($, on) => {
  let box = { text: 'one two three four five six', cursor: 27 }
  on('clock.now', () => ({ value: 1000 }))
  on('prompt.change', (_, e) => ({ text: e.text, cursor: e.cursor }))
  on('prompt.read', () => ({ value: box }))
  on('prompt.fill', (_, e) => {
    box = { text: e.text, cursor: e.cursor ?? e.text.length }
    return { isFilled: true }
  })
  await ($.prompt as unknown as { change: (e: unknown) => Promise<unknown> }).change({ ...box, origin: { kind: 'composer' } })
  const ui = await $.ui.mount(beside(20))
  // Rows: [◀ ▶] at y 0-2, [« »] at y 3-5; each button 9 columns wide.
  const up = async (x: number, y = 1) => {
    await ui.pointer({ type: 'up', x, y, button: 'left' })
    await ui.advance(20)
  }
  await up(2, 4)
  expect(box.cursor).toBe(24)
  await up(2, 4)
  expect(box.cursor).toBe(19)
  await up(12, 4)
  expect(box.cursor).toBe(23)
  for (let i = 0; i < 5; i++) await up(2)
  expect(box.cursor).toBe(23 - (1 + 1 + 3 + 3 + 5))
  await ui.unmount()
})

test('header: word wrap drawn by us, the last 2 rows short beside the buttons', { options: { placement: 'header' } }, async ($, on) => {
  const painted: { start: number }[][] = []
  on('prompt.change', (_, e) => ({ text: e.text, cursor: e.cursor }))
  on('prompt.paint', (_, e) => {
    painted.push(e.decorations as { start: number }[])
    return { value: { isPainted: true, text: e.text ?? '', cursor: 0 } }
  })
  // bodyColumns 50 -> 55 columns: full rows 51, rows beside the buttons 33.
  const bandUi = await $.ui.mount(band(false))
  const change = ($.prompt as unknown as { change: (e: unknown) => Promise<unknown> }).change
  await change({ text: 'x', cursor: 1, origin: { kind: 'composer' } })
  const ui = await $.ui.mount(beside(20))
  await ui.drawn()
  const words = Array.from({ length: 30 }, (_, i) => `w${i}xx`).join(' ')
  await change({ text: words, cursor: words.length, origin: { kind: 'composer' } })
  const at = painted[painted.length - 1]!.map(d => d.start)
  const rows = [0, ...at].map((s0, k) => words.slice(s0, [...at, words.length][k]))
  expect(rows.slice(0, -2).every(r => r.length <= 51)).toBe(true)
  expect(rows.slice(-2).every(r => r.length <= 33)).toBe(true)
  expect(rows.slice(0, -2).some(r => r.length > 33)).toBe(true)
  expect(rows.join('')).toBe(words)
  // Short text: one row, short, no break.
  await change({ text: 'hello there', cursor: 11, origin: { kind: 'composer' } })
  expect(painted[painted.length - 1]).toEqual([])
  await ui.unmount()
  await bandUi.unmount()
})

test('⋯ flips to page 2: Clear empties the box, Send sends it', { options: { placement: 'header' } }, async ($, on) => {
  let box = { text: 'hello', cursor: 5 }
  const sent: string[] = []
  on('prompt.change', (_, e) => ({ text: e.text, cursor: e.cursor }))
  on('prompt.read', () => ({ value: box }))
  on('prompt.fill', (_, e) => {
    box = { text: e.text, cursor: e.cursor ?? e.text.length }
    return { isFilled: true }
  })
  on('prompt.submit', (_, e) => {
    sent.push(e.text)
    return { text: e.text }
  })
  const change = ($.prompt as unknown as { change: (e: unknown) => Promise<unknown> }).change
  await change({ ...box, origin: { kind: 'composer' } })
  const ui = await $.ui.mount(beside(20))
  const up = async (x: number, y: number) => {
    await ui.pointer({ type: 'up', x, y, button: 'left' })
    await ui.advance(20)
  }
  // Page 1: rows y 0-2, 3-5, ⋯ at y 6.
  await up(5, 6)
  let drawn = JSON.stringify(await ui.drawn())
  expect(drawn).toContain('Clear')
  expect(drawn).not.toContain('◀')
  // Page 2: [Clear Send] y 0-2, ⋯ at y 3. Clear is left.
  await up(2, 1)
  expect(box.text).toBe('')
  await change({ text: 'again', cursor: 5, origin: { kind: 'composer' } })
  box = { text: 'again', cursor: 5 }
  drawn = JSON.stringify(await ui.drawn())
  expect(drawn).toContain('◀')
  await up(5, 6)
  await up(12, 1)
  expect(sent).toEqual(['again'])
  await ui.unmount()
})
