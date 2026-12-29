import { z } from 'zod'
import { type AgentProvider, providerSchema } from './agents.js'

/**
 * Skills and MCP servers the user adds in Settings → Agents → Skills & MCP. Owlto passes each
 * one to the workers of the coding agents it is turned on for, when it starts them; the
 * agents' own config files are never changed.
 */

/** Which coding agents get an item: every agent, including ones connected later, or a list. */
export const toolkitAgentsSchema = z.union([
  z.literal('all'),
  z.array(providerSchema).transform((list) => [...new Set(list)].sort())
])
export type ToolkitAgents = z.infer<typeof toolkitAgentsSchema>

/** Skill folder names follow the Agent Skills rule: lowercase words joined by hyphens. */
export const skillNameSchema = z
  .string()
  .max(64)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
/** MCP server names become tool prefixes (`mcp__<name>__…`) and Codex config keys. */
export const mcpNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/)
/** Owlto's own worker tools use this name. */
export const RESERVED_MCP_NAMES: readonly string[] = ['owlto']

/** Names of the environment variables or headers whose values are kept encrypted. */
const secretNamesSchema = z
  .array(z.string().trim().min(1).max(128))
  .max(32)
  .transform((list) => [...new Set(list)].sort())

export const mcpServerSpecSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('stdio'),
    command: z.string().trim().min(1).max(1024),
    args: z.array(z.string().max(4096)).max(64),
    env: secretNamesSchema
  }),
  z.object({
    type: z.literal('http'),
    url: z
      .string()
      .trim()
      .max(2048)
      .refine((value) => /^https?:\/\//i.test(value) && URL.canParse(value)),
    headers: secretNamesSchema
  })
])
export type McpServerSpec = z.infer<typeof mcpServerSpecSchema>

export const toolkitSkillSchema = z.object({
  id: z.string(),
  name: skillNameSchema,
  description: z.string().max(1024),
  agents: toolkitAgentsSchema
})
export type ToolkitSkill = z.infer<typeof toolkitSkillSchema>

export const toolkitMcpSchema = z.object({
  id: z.string(),
  name: mcpNameSchema,
  server: mcpServerSpecSchema,
  agents: toolkitAgentsSchema
})
export type ToolkitMcp = z.infer<typeof toolkitMcpSchema>

export const toolkitSettingsSchema = z.object({
  skills: z.array(toolkitSkillSchema).catch([]).default([]),
  mcp: z.array(toolkitMcpSchema).catch([]).default([])
})
export type ToolkitSettings = z.infer<typeof toolkitSettingsSchema>
export const defaultToolkitSettings: ToolkitSettings = { skills: [], mcp: [] }

export const toolkitKindSchema = z.enum(['skill', 'mcp'])
export type ToolkitKind = z.infer<typeof toolkitKindSchema>

export const toolkitItemSchema = z.object({ kind: toolkitKindSchema, id: z.string() }).strict()
export type ToolkitItem = z.infer<typeof toolkitItemSchema>

export const toolkitSetAgentsSchema = toolkitItemSchema
  .extend({ agents: toolkitAgentsSchema })
  .strict()
export type ToolkitSetAgents = z.infer<typeof toolkitSetAgentsSchema>

/** A secret's value; null keeps the value already stored under that name. */
const secretValuesSchema = z.record(z.string().max(128), z.string().max(8192).nullable())

/** Adds an MCP server (`id` null) or replaces one. */
export const toolkitSaveMcpSchema = z
  .object({
    id: z.string().nullable(),
    name: mcpNameSchema,
    server: mcpServerSpecSchema,
    secrets: secretValuesSchema,
    agents: toolkitAgentsSchema
  })
  .strict()
export type ToolkitSaveMcp = z.infer<typeof toolkitSaveMcpSchema>

/** Starts a server once to list its tools, before or after it is saved. */
export const toolkitTestMcpSchema = toolkitSaveMcpSchema.omit({ agents: true, name: true }).strict()
export type ToolkitTestMcp = z.infer<typeof toolkitTestMcpSchema>
export type ToolkitTestResult = { ok: true; tools: number } | { ok: false; message: string }

/** Servers pasted as the common `{ "mcpServers": { … } }` JSON. */
export const toolkitImportMcpJsonSchema = z
  .object({ json: z.string().min(1).max(200_000), agents: toolkitAgentsSchema })
  .strict()
export type ToolkitImportMcpJson = z.infer<typeof toolkitImportMcpJsonSchema>

/** Whether `provider` gets an item. */
export function toolkitTargets(agents: ToolkitAgents, provider: AgentProvider): boolean {
  return agents === 'all' || agents.includes(provider)
}

/**
 * Splits a command line typed in one field into the program and its arguments. Single and
 * double quotes group words; a backslash escapes the next character outside single quotes.
 */
export function splitCommandLine(line: string): string[] {
  const words: string[] = []
  let word = ''
  let started = false
  let quote: '"' | "'" | null = null
  for (let i = 0; i < line.length; i++) {
    const char = line[i]
    if (quote === "'") {
      if (char === "'") quote = null
      else word += char
    } else if (char === '\\' && i + 1 < line.length) {
      word += line[++i]
      started = true
    } else if (quote === '"') {
      if (char === '"') quote = null
      else word += char
    } else if (char === '"' || char === "'") {
      quote = char
      started = true
    } else if (/\s/.test(char)) {
      if (started) words.push(word)
      word = ''
      started = false
    } else {
      word += char
      started = true
    }
  }
  if (started) words.push(word)
  return words
}

/** The command line `splitCommandLine` reads back as `words`. */
export function joinCommandLine(words: readonly string[]): string {
  return words
    .map((word) =>
      word && /^[A-Za-z0-9_@%+=:,./-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`
    )
    .join(' ')
}
