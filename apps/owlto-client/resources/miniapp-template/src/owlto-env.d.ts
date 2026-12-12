// Types for what Owlto gives a mini app. Owlto writes this file; leave it as it is.

declare module '*.module.css' {
  const classes: Readonly<Record<string, string>>
  export default classes
}

// Images and fonts an app imports are inlined into its bundle as data: URLs.
declare module '*.gif' {
  const url: string
  export default url
}
declare module '*.jpeg' {
  const url: string
  export default url
}
declare module '*.jpg' {
  const url: string
  export default url
}
declare module '*.png' {
  const url: string
  export default url
}
declare module '*.svg' {
  const url: string
  export default url
}
declare module '*.webp' {
  const url: string
  export default url
}
declare module '*.woff' {
  const url: string
  export default url
}
declare module '*.woff2' {
  const url: string
  export default url
}

declare module '@owlto/app' {
  /** A JSON Schema object describing the value `owlto.ai.json` must return. */
  export type JsonSchema = Record<string, unknown>

  export type AiOptions = {
    /** Extra instructions for the model, such as the role it plays. */
    system?: string
    /** Up to 4 images as `data:image/...;base64,` URLs: PNG, JPEG, GIF, or WebP, 5 MB each. */
    images?: string[]
  }

  export type CompleteOptions = AiOptions & {
    /** Streams the answer: called with the whole text so far while the agent writes it. */
    onText?: (text: string) => void
  }

  /** The app the user was in when Owlto showed this mini app. */
  export type SourceApp = { name: string | null; bundleId: string | null }

  /** What `owlto.on('open')` hears each time a floating panel shows. */
  export type OpenEvent = { appId: string; app: SourceApp | null }

  /** Owlto's theme, resolved to light or dark. */
  export type Theme = 'light' | 'dark'
  /** Owlto's language. */
  export type Locale = 'en' | 'zh-CN'

  export const owlto: {
    /** Needs "ai" in permissions in owlto.app.json. Rejects with a reason to show the user. */
    ai: {
      /** Sends one prompt to the user's agent and resolves to its text answer. */
      complete(prompt: string, options?: CompleteOptions): Promise<string>
      /** Sends one prompt and resolves to a value that matches `schema`. */
      json<T = unknown>(prompt: string, schema: JsonSchema, options?: AiOptions): Promise<T>
    }
    /** This app's own saved data, kept by Owlto. Values are any JSON. */
    storage: {
      get<T = unknown>(key: string): Promise<T | null>
      set(key: string, value: unknown): Promise<void>
      delete(key: string): Promise<void>
      keys(): Promise<string[]>
    }
    /**
     * The Mac outside Owlto. Each call acts on the app the user was in when Owlto showed this
     * mini app (with its hotkey); opened from Owlto's own list, there is none.
     */
    system: {
      /** That app's name and bundle id, or null. Needs no permission. */
      frontmostApp(): Promise<SourceApp | null>
      /**
       * The text selected in that app, or null when there is none. Read through Accessibility,
       * or for apps that do not report it (Chrome, Electron apps) through ⌘C just before the
       * panel showed, with the clipboard put back. Needs "selection" in permissions.
       */
      selection(): Promise<string | null>
      /**
       * Writes text into that app where its cursor is, hiding the panel first. Needs "insert"
       * in permissions.
       */
      insertText(text: string): Promise<void>
      /**
       * Captures the screen under the pointer as a JPEG data URL, leaving this app out. Needs
       * "screen" in permissions.
       */
      captureScreen(): Promise<{ image: string; width: number; height: number }>
    }
    /** Owlto's theme now; Owlto's theme variables in base.css already follow it. */
    theme(): Theme
    /** Owlto's language now, such as for the language of AI answers. */
    locale(): Locale
    /** Listens for Owlto's events; returns a function that stops listening. */
    on(name: 'open', listener: (data: OpenEvent) => void): () => void
    /** Fires when the user changes Owlto's theme, or macOS's while Owlto follows it. */
    on(name: 'theme', listener: (theme: Theme) => void): () => void
    /** Fires when the user changes Owlto's language. */
    on(name: 'locale', listener: (locale: Locale) => void): () => void
  }
}
