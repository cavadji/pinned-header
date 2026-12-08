export type HeaderInfo = { version: string; cwd: string }

declare module 'claude-code' {
  interface PluginState {
    'pinned-header': { frame: number; info: HeaderInfo | null }
  }
}
