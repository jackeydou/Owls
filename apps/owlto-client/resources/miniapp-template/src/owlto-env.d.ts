// Types for what Owlto gives a mini app. Owlto writes this file; leave it as it is.

declare module '*.module.css' {
  const classes: Readonly<Record<string, string>>
  export default classes
}

declare module '@owlto/app' {
  /** A JSON Schema object describing the value `owlto.ai.json` must return. */
  export type JsonSchema = Record<string, unknown>

  export type AiOptions = {
    /** Extra instructions for the model, such as the role it plays. */
    system?: string
  }

  export const owlto: {
    ai: {
      /** Sends one prompt to the user's agent and resolves to its text answer. */
      complete(prompt: string, options?: AiOptions): Promise<string>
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
    /** Listens for Owlto's events; returns a function that stops listening. */
    on(name: 'open', listener: (data: unknown) => void): () => void
  }
}
