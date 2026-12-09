import type { ClientModule } from 'claude-code'

// The floating buttons: rows of bordered boxes, rowsPerButton tall, so a tap
// has a big target; a row of two splits its width (the arrows). A tap posts
// the button's key to the hooks module.
type Btn = { key: string; label: string; primary: boolean; long?: string; thin?: boolean }
type Props = { rows: Btn[][]; rowsPerButton: number; width: number; heights?: number[] }
type State = { down: string }

const REPEATS = new Set(['left', 'right', 'wleft', 'wright'])
const TICK_MS = 70
const DELAY_TICKS = 5
let holdKey = ''
let held = 0

const Keys: ClientModule<Props, State> = (props, surface) => {
  const { Box, Text } = surface.elements
  const down = surface.state?.down ?? ''
  const at = (x: number, y: number): Btn | undefined => {
    const hs = props.heights ?? props.rows.map(() => props.rowsPerButton)
    let r = 0
    let top = 0
    while (r < hs.length && y >= top + hs[r]!) top += hs[r++]!
    const row = y < 0 ? undefined : props.rows[r]
    const width = surface.columns > 0 ? surface.columns : props.width
    if (row === undefined || x < 0 || x >= width) return undefined
    return row[Math.floor((x * row.length) / Math.max(1, width))]
  }

  // Held arrows repeat: one step on the press, then after a short pause a
  // step every tick until the finger lifts.
  if (surface.state === undefined) {
    surface.every(TICK_MS, () => {
      if (!REPEATS.has(holdKey)) return
      held += 1
      if (held >= DELAY_TICKS) surface.post({ k: holdKey })
    })
  }

  surface.onPointer(ev => {
    if (ev.type === 'down') {
      const key = at(ev.x, ev.y)?.key ?? ''
      holdKey = key
      held = 0
      if (REPEATS.has(key)) surface.post({ k: key, p: `down@${ev.x},${ev.y}` })
      surface.setState({ down: key })
    }
    if (ev.type === 'up') {
      const b = at(ev.x, ev.y)
      const wasDown = surface.state?.down ?? ''
      // Over the header the 'down' may never reach us (only 'up' does): then
      // the 'up' alone is the tap, for every button, arrows included.
      const isTap = b !== undefined && (wasDown === '' ? true : b.key === wasDown && !REPEATS.has(b.key))
      // One post per frame (a later one replaces it): the tap carries the log.
      if (isTap) surface.post({ k: b.key, p: `up@${ev.x},${ev.y}` })
      holdKey = ''
      held = 0
      surface.setState({ down: '' })
    }
  })

  return (
    <Box flexDirection="column" width="100%">
      {props.rows.map((row, r) => (
        <Box key={`row:${r}`} flexDirection="row" width="100%" height={(props.heights ?? [])[r] ?? props.rowsPerButton}>
          {row.map(b =>
            b.thin === true ? (
              // A 1-row button: a border takes 3 rows, so its sides are drawn
              // as │ at both ends, and it has its own lighter fill.
              <Box
                key={b.key}
                flexDirection="row"
                width={`${Math.floor(100 / row.length)}%`}
                height={1}
                backgroundColor={b.key === down ? '#3a3a3a' : '#1c1c1c'}
              >
                <Text color="gray">│</Text>
                <Box flexGrow={1} justifyContent="center">
                  <Text wrap="truncate">{b.label}</Text>
                </Box>
                <Text color="gray">│</Text>
              </Box>
            ) : (
            <Box
              key={b.key}
              width={`${Math.floor(100 / row.length)}%`}
              height={(props.heights ?? [])[r] ?? props.rowsPerButton}
              borderStyle={((props.heights ?? [])[r] ?? props.rowsPerButton) >= 3 ? 'round' : undefined}
              borderColor={b.primary ? 'green' : 'gray'}
              backgroundColor={b.key === down ? '#3a3a3a' : '#111111'}
              justifyContent="center"
              alignItems="center"
            >
              <Text bold={b.primary} wrap="truncate">
                {b.label}
              </Text>
            </Box>
            ),
          )}
        </Box>
      ))}
    </Box>
  )
}

export default Keys
