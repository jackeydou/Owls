#!/usr/bin/env node
// A scripted ACP agent that keeps its sessions on disk, as real agents do, so a test can see
// what each session read across the processes the Router engine starts. It answers for both
// Cursor and Antigravity. In the working directory:
// - `.mock-sessions.json` holds the prompts each session took, by session id, and a counter.
// - `.mock-flags.json` changes the next steps: `lost` forgets the saved sessions, `noLoad` hides
//   `session/load`, `prompt` ('error' | 'exit' | 'refusal' | 'late-exit' | 'wait') is used up by
//   one prompt, `model` ('wait') holds the next model choice until a cancel.
const { existsSync, readFileSync, writeFileSync } = require('node:fs')
const readline = require('node:readline')

const read = (file, fallback) =>
  existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fallback
const write = (file, value) => writeFileSync(file, JSON.stringify(value))
const flags = () => read('.mock-flags.json', {})
const state = () => read('.mock-sessions.json', { count: 0, sessions: {}, prompts: [] })
const take = (name) => {
  const { [name]: value, ...rest } = flags()
  if (value) write('.mock-flags.json', rest)
  return value
}
const send = (frame) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...frame })}\n`)
const models = {
  currentModelId: 'default',
  availableModels: [{ modelId: 'default' }, { modelId: 'other' }]
}
let cancel = null

async function prompt({ sessionId, prompt }) {
  const saved = state()
  const text = prompt.map((block) => block.text).join('\n')
  const mode = take('prompt')
  saved.prompts.push({ sessionId, text, ...(mode ? { mode } : {}) })
  write('.mock-sessions.json', saved)
  const chunk = () =>
    send({
      method: 'session/update',
      params: {
        sessionId,
        update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'ok' } }
      }
    })
  // Says nothing about the prompt: agents send these for a session at any time.
  send({
    method: 'session/update',
    params: { sessionId, update: { sessionUpdate: 'available_commands_update' } }
  })
  if (mode === 'error') throw new Error('overloaded')
  if (mode === 'exit') process.exit(1)
  // ACP: a refused prompt is left out of the session's history.
  if (mode === 'refusal') return { stopReason: 'refusal' }
  chunk()
  if (mode === 'late-exit') {
    setTimeout(() => process.exit(1), 50)
    return new Promise(() => {})
  }
  if (mode === 'wait') {
    await new Promise((resolve) => {
      cancel = resolve
    })
    return { stopReason: 'cancelled' }
  }
  return { stopReason: 'end_turn' }
}

function handle({ method, params }) {
  switch (method) {
    case 'initialize':
      return {
        protocolVersion: 1,
        agentCapabilities: { loadSession: !flags().noLoad, mcpCapabilities: { http: true } }
      }
    case 'session/new': {
      const saved = state()
      const sessionId = `session-${++saved.count}`
      saved.sessions[sessionId] = true
      write('.mock-sessions.json', saved)
      return { sessionId, models }
    }
    case 'session/load': {
      const saved = state()
      if (take('lost')) {
        saved.sessions = {}
        write('.mock-sessions.json', saved)
      }
      if (!saved.sessions[params.sessionId]) throw new Error('Session not found')
      return { models }
    }
    case 'session/set_model':
      if (take('model')) {
        write('.mock-model-wait', true)
        return new Promise((resolve) => {
          cancel = () => resolve({})
        })
      }
      return {}
    case 'session/prompt':
      return prompt(params)
    default:
      throw Object.assign(new Error('Method not found'), { code: -32601 })
  }
}

const lines = readline.createInterface({ input: process.stdin })
lines.on('line', async (line) => {
  const frame = JSON.parse(line)
  if (frame.method === 'session/cancel') cancel?.()
  if (frame.id === undefined || !frame.method) return
  try {
    send({ id: frame.id, result: await handle(frame) })
  } catch (error) {
    send({ id: frame.id, error: { code: error.code ?? -32603, message: error.message } })
  }
})
lines.on('close', () => process.exit(0))
