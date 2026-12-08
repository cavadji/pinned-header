import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { HeaderInfo } from '../types'

const frame = atom({ plugin: 'pinned-header', key: 'frame' } as const, 0)
const info = atom({ plugin: 'pinned-header', key: 'info' } as const, null as HeaderInfo | null)

const ORANGE = '#D97757'

// The mascot, three rows tall: idle, glance, blink, wave.
const FRAMES: readonly (readonly string[])[] = [
  [' ▐▛███▜▌ ', '▝▜█████▛▘', '  ▘▘ ▝▝  '],
  [' ▐▛███▜▌ ', '▝▜█████▛▘', '  ▘▘ ▝▝  '],
  [' ▐▛▜██▜▌ ', '▝▜█████▛▘', '  ▘▘ ▝▝  '],
  [' ▐▛███▜▌ ', '▝▜█████▛▘', '  ▘▘ ▝▝  '],
  [' ▐▛██▛▜▌ ', '▝▜█████▛▘', '  ▘▘ ▝▝  '],
  [' ▐█████▌ ', '▝▜█████▛▘', '  ▘▘ ▝▝  '],
  [' ▐▛███▜▌▗', '▝▜█████▛▘', '  ▝▘ ▘▝  '],
  [' ▐▛███▜▌▝', '▝▜█████▛▘', '  ▘▘ ▝▝  '],
]
const SPARKS = ['✶', '✷', '✸', '✹', '✺', '✹', '✸', '✷']

const tidy = (cwd: string): string => cwd.replace(/^\/home\/[^/]+/, '~').replace(/^\/Users\/[^/]+/, '~')

// The header block, shared by the band and the panel.
async function header($: EngineInterface, e: Parameters<EngineInterface['ui']['resolve']>[0], isWorking: boolean) {
  const data = await read($, info)
  if (data === null) {
    return null
  }
  const n = await read($, frame)
  const art = FRAMES[Math.floor(n / 4) % FRAMES.length] ?? FRAMES[0] ?? []
  const spark = SPARKS[n % SPARKS.length] ?? '✶'
  const { Box, Text } = $.ui.resolve(e)

  return (
    <Box flexDirection="row" gap={2}>
      <Box flexDirection="column">
        {art.map((line, i) => (
          <Text key={`a${i}`} color={ORANGE}>{line}</Text>
        ))}
      </Box>
      <Box flexDirection="column" flexShrink={1}>
        <Text>
          <Text bold>Claude Code</Text>
          <Text dimColor> v{data.version}</Text>
        </Text>
        <Text color={ORANGE}>{spark} {isWorking ? 'working…' : 'ready'}</Text>
        <Text dimColor wrap="truncate-start">{data.cwd}</Text>
      </Box>
    </Box>
  )
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const result = await next(e)
    const { version } = await $.session.version()
    const cwd = await $.session.cwd()
    await update($, info, () => ({ version, cwd: tidy(cwd) }))
    $.clock.every(450, () => update($, frame, n => (n + 1) % (FRAMES.length * 4)))
    // Close the old "Station" panel left open by an earlier version of this mod.
    await $.ui.close({ id: 'station' }).catch(() => undefined)

    return result
  })

  // The header lives in the status line under the prompt: always on screen, never collapsed.
  on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
    const head = e.props.maxRows >= 3 ? await header($, e, e.props.isWorking) : null
    if (head === null) {
      return next(e)
    }
    if (e.props.text === null || e.props.isManaged) {
      return head
    }
    // Keep the person's own status line command output under the header.
    const { Box } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        {head}
        {await next(e)}
      </Box>
    )
  })
}
