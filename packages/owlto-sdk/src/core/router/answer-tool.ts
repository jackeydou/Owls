import { z } from 'zod'
import { type RouterTool, RouterToolError } from './tools.js'

/**
 * An `answer` tool whose input is a JSON Schema the caller gave, for one-shot agent turns
 * that must return a value of that shape. A malformed answer goes back to the model to fix.
 * Throws when the schema is not one Owlto can use.
 */
export function jsonAnswerTool(
  jsonSchema: Record<string, unknown>,
  copy: { value: string; description: string; next: string }
): { tool: RouterTool; answer(): { value: unknown } | null } {
  let value: z.ZodType
  try {
    value = z.fromJSONSchema(jsonSchema)
  } catch {
    throw new Error('The schema is not a JSON Schema Owlto can use.')
  }
  const schema = z.object({ value: value.describe(copy.value) })
  let answer: { value: unknown } | null = null
  const tool: RouterTool = {
    name: 'answer',
    label: 'Answer',
    description: copy.description,
    schema,
    async execute(args) {
      const parsed = schema.safeParse(args)
      if (!parsed.success) {
        const issues = parsed.error.issues
          .slice(0, 5)
          .map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`)
          .join('; ')
        throw new RouterToolError('invalid_request', `Invalid answer. ${issues}. Call again.`)
      }
      answer = { value: parsed.data.value }
      return JSON.stringify({ ok: true, next: copy.next })
    }
  }
  return { tool, answer: () => answer }
}
