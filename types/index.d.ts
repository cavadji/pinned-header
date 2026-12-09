export type HeaderInfo = { version: string; cwd: string; path?: string; user: string; home: string; session?: string }
export type TurnId = string | null
export type Pending = { id: string; label: string } | null
export type Question = {
  id: string
  header: string
  question: string
  options: string[]
  multi: boolean
  index: number
  total: number
  picked: string[]
} | null
export type Callout = { label: string; detail: string }
export type Made = { kind: 'file' | 'page' | 'text'; label: string; link: string; tidy: string }
export type Usage = {
  context: number | null
  tokens: number | null
  cost: number | null
  limits: { kind: string; percent: number }[]
}

declare module 'claude-code' {
  interface PluginState {
    hud: {
      // keys-hooks.tsx (tap buttons)
      draft: string
      turnId: TurnId
      answer: string
      isCopied: boolean
      pending: Pending
      question: Question
      suggestion: string
      page: number
      keysOn: boolean
      // register.tsx (header)
      frame: number
      info: HeaderInfo | null
      usage: Usage | null
      showVersion: boolean
      title: string | null
      buttonsShown: boolean
      note: string | null
      copied: 'ok' | 'fail' | null
      choice: number
      colour: number
      colourMenu: boolean
      made: Made[]
      madeView: number
      titleMode: boolean
      typedTitle: string | null
      callout: Callout | null
    }
  }
}
