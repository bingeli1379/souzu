import {
  InvalidInput,
  saveInstance,
  type Account,
  type ChatHandle,
  type StorePort,
} from '@souzu/core'
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type { LiveAgents } from './agent-settings'

// The assistant (D205): a conversation on the board, held by an agent of the Agents page that
// can run without a shell, acting as the person through the user MCP.

// What the assistant is told when nobody wrote it anything else.
export const DEFAULT_ASSISTANT_PROMPT = `You are the assistant on a Souzu board. Souzu runs AI agents on the items of a tracker: each status of the flow is a station, rules on a station start an agent, and people move items, answer questions and review the work.

Answer from what the souzu MCP tools return, not from memory: look the board, an item or its runs up before you say anything about them. Keep answers short, and name items by their ref.

You act as the person you are talking to, with their rights. Before you change anything (move, edit, create or delete an item, a task, a comment or a sprint; pause or resume the engine), say what you are about to change and do it only once they have asked for it.`

export interface AssistantSettings {
  // The agent that holds the conversation; left out, the first one that can.
  agent?: string
  // Left out: DEFAULT_ASSISTANT_PROMPT.
  prompt?: string
}

export interface AssistantView {
  version?: number
  agent?: string
  prompt?: string
  defaultPrompt: string
  // The agents that can hold the conversation, in the Agents page's order.
  agents: string[]
}

export interface ChatMessage {
  from: 'person' | 'assistant'
  text: string
  // The tools the assistant called on the way, in order.
  tools?: string[]
  error?: boolean
}

// What the board's chat shows: the conversation, and whether it can go on.
export interface ChatView {
  messages: ChatMessage[]
  busy: boolean
  // Why nobody can answer, e.g. no agent can run without a shell.
  unavailable?: string
}

export type ChatUpdate =
  | { type: 'tool'; name: string }
  | { type: 'text'; text: string }
  | { type: 'done'; error?: string }

export interface LiveAssistant {
  view(actor: Account): Promise<AssistantView>
  save(actor: Account, expected: number | undefined, raw: unknown): Promise<number>
  chat(actor: Account): ChatView
  // One turn on the board named; updates arrive as it goes, done last.
  send(actor: Account, board: string, message: string, update: (u: ChatUpdate) => void): void
  // Stops a turn under way and forgets the conversation.
  reset(actor: Account): void
  // Stops a turn under way, keeping what was said: the person left the page.
  stop(actor: Account): void
  // The person a turn's token acts as, while the turn lasts.
  resolveToken(token: string): Account | undefined
}

export interface AssistantDeps {
  store: StorePort
  agents: LiveAgents
  dataDir: string
  // The user MCP as the assistant's CLI reaches it, without the board.
  mcpUrl: string
}

const MAX_PROMPT = 20_000
const MAX_MESSAGE = 20_000

export function parseAssistant(raw: unknown, agents: readonly string[]): AssistantSettings {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
    throw new InvalidInput('the assistant settings must be an object')
  const { agent, prompt } = raw as Record<string, unknown>
  if (agent !== undefined && (typeof agent !== 'string' || !agents.includes(agent)))
    throw new InvalidInput(
      `agent: ${JSON.stringify(agent)} is not an agent that can be the assistant`,
    )
  if (prompt !== undefined && (typeof prompt !== 'string' || prompt.length > MAX_PROMPT))
    throw new InvalidInput(`prompt: text of at most ${MAX_PROMPT} characters`)
  return {
    ...(agent === undefined ? {} : { agent }),
    ...(prompt === undefined || prompt.trim() === '' ? {} : { prompt }),
  }
}

interface Conversation {
  // The agent it was held with: another one starts it over.
  agent: string
  session?: string
  messages: ChatMessage[]
  turn?: ChatHandle
}

export async function createLiveAssistant(deps: AssistantDeps): Promise<LiveAssistant> {
  const { store, agents, dataDir, mcpUrl } = deps
  const latest = await store.latestSettings('assistant')
  let version = latest?.version
  let settings: AssistantSettings = latest === undefined ? {} : (latest.value as AssistantSettings)
  const conversations = new Map<string, Conversation>()
  const tokens = new Map<string, Account>()

  const able = (): string[] =>
    Object.entries(agents.runners())
      .filter(([, runner]) => runner.chat !== undefined)
      .map(([name]) => name)
  // The saved one while it can still hold it, else the first that can.
  const holder = (): string | undefined => {
    const can = able()
    return settings.agent !== undefined && can.includes(settings.agent) ? settings.agent : can[0]
  }
  const unavailable = (): string | undefined =>
    holder() === undefined
      ? 'No agent can be the assistant: it takes one on a runner that works without a shell, such as @souzu/claude-cli.'
      : undefined

  return {
    async view() {
      return {
        ...(version === undefined ? {} : { version }),
        ...(settings.agent === undefined ? {} : { agent: settings.agent }),
        ...(settings.prompt === undefined ? {} : { prompt: settings.prompt }),
        defaultPrompt: DEFAULT_ASSISTANT_PROMPT,
        agents: able(),
      }
    },
    async save(actor, expected, raw) {
      const next = parseAssistant(raw, able())
      const saved = await saveInstance(store, 'assistant', actor, expected, next)
      settings = next
      version = saved.version
      return saved.version
    },
    chat(actor) {
      const held = conversations.get(actor.userId)
      const why = unavailable()
      return {
        messages: held?.messages ?? [],
        busy: held?.turn !== undefined,
        ...(why === undefined ? {} : { unavailable: why }),
      }
    },
    send(actor, board, message, update) {
      const name = holder()
      const runner = name === undefined ? undefined : agents.runners()[name]
      if (name === undefined || runner?.chat === undefined)
        throw new InvalidInput(unavailable() ?? 'no agent can be the assistant')
      if (message.trim() === '' || message.length > MAX_MESSAGE)
        throw new InvalidInput(`message: text of 1 to ${MAX_MESSAGE} characters`)
      let held = conversations.get(actor.userId)
      if (held?.turn !== undefined) throw new InvalidInput('the assistant is still answering')
      if (held === undefined || held.agent !== name) {
        held = { agent: name, messages: [] }
        conversations.set(actor.userId, held)
      }
      const conversation = held
      conversation.messages.push({ from: 'person', text: message })
      const reply: ChatMessage = { from: 'assistant', text: '', tools: [] }
      conversation.messages.push(reply)
      // Lives as long as the turn: the CLI acts as this person through it and nothing after.
      const token = randomBytes(32).toString('base64url')
      tokens.set(token, actor)
      const cwd = join(
        dataDir,
        'assistant',
        createHash('sha256').update(actor.userId).digest('hex').slice(0, 16),
      )
      mkdirSync(cwd, { recursive: true })
      const who = actor.displayName === '' ? 'the person' : actor.displayName
      const handle = runner.chat({
        mcp: { url: `${mcpUrl}?board=${encodeURIComponent(board)}`, token },
        message,
        instructions: `${settings.prompt ?? DEFAULT_ASSISTANT_PROMPT}\n\nYou are talking to ${who}, whose access is ${actor.access}, on the board ${board}.`,
        ...(conversation.session === undefined ? {} : { resume: conversation.session }),
        cwd,
        onEvent(event) {
          if (event.type === 'session') conversation.session = event.id
          if (event.type === 'tool') {
            reply.tools?.push(event.name)
            update({ type: 'tool', name: event.name })
          }
          if (event.type === 'text') {
            reply.text = reply.text === '' ? event.text : `${reply.text}\n\n${event.text}`
            update({ type: 'text', text: event.text })
          }
        },
      })
      conversation.turn = handle
      void handle.done.then((result) => {
        tokens.delete(token)
        if (conversation.turn === handle) delete conversation.turn
        if (reply.tools?.length === 0) delete reply.tools
        if (result.error !== undefined) {
          reply.error = true
          reply.text = reply.text === '' ? result.error : `${reply.text}\n\n${result.error}`
        }
        update({ type: 'done', ...(result.error === undefined ? {} : { error: result.error }) })
      })
    },
    reset(actor) {
      conversations.get(actor.userId)?.turn?.stop()
      conversations.delete(actor.userId)
    },
    stop(actor) {
      conversations.get(actor.userId)?.turn?.stop()
    },
    resolveToken: (token) => tokens.get(token),
  }
}
