import {
  Forbidden,
  InvalidInput,
  NotFound,
  type Account,
  type ChatSpec,
  type RunnerPort,
} from '@souzu/core'
import { createSqliteStore, migrate, openDatabase, STORE_MIGRATIONS } from '@souzu/sqlite'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import type { LiveAgents } from './agent-settings'
import { createLiveAssistant, DEFAULT_ASSISTANT_PROMPT, type ChatUpdate } from './assistant'

const person = (access: Account['access'], userId = 'u1'): Account => ({
  userId,
  username: userId,
  displayName: `Person ${userId}`,
  access,
  disabled: false,
  createdAt: '2026-12-25T00:00:00.000Z',
})

// A runner whose turns a test finishes by hand, and what each turn was given.
function chatting() {
  const specs: ChatSpec[] = []
  const finish: ((r: { error?: string }) => void)[] = []
  const stopped: number[] = []
  const runner: RunnerPort = {
    start: () => ({ exit: Promise.resolve({ code: 0, signal: null }), terminate() {} }),
    chat(spec) {
      const n = specs.push(spec) - 1
      return {
        done: new Promise((resolve) => (finish[n] = resolve)),
        stop: () => {
          stopped.push(n)
          finish[n]?.({})
        },
      }
    },
  }
  return { runner, specs, finish, stopped }
}

async function setup(runners: Record<string, RunnerPort>) {
  const db = openDatabase(':memory:')
  migrate(db, STORE_MIGRATIONS)
  const store = createSqliteStore(db, { now: () => new Date() })
  const agents = { runners: () => runners } as unknown as LiveAgents
  const assistant = await createLiveAssistant({
    store,
    agents,
    dataDir: mkdtempSync(join(tmpdir(), 'souzu-assistant-')),
    mcpUrl: 'http://127.0.0.1:8787/mcp',
  })
  return { store, assistant }
}

const settle = () => new Promise((r) => setTimeout(r, 0))

describe('the assistant (D205)', () => {
  it('acts as the person through a token that only lasts the turn', async () => {
    const claude = chatting()
    const { assistant } = await setup({ claude: claude.runner })
    const member = person('member')
    const updates: ChatUpdate[] = []
    assistant.send(member, 'main', 'What waits in To Do?', (u) => updates.push(u))
    const [spec] = claude.specs
    expect(spec?.mcp.url).toBe('http://127.0.0.1:8787/mcp?board=main')
    expect(spec?.message).toBe('What waits in To Do?')
    expect(spec?.instructions).toContain(DEFAULT_ASSISTANT_PROMPT)
    expect(spec?.instructions).toContain('Person u1, whose access is member, on the board main')
    expect(assistant.resolveToken(spec?.mcp.token ?? '')).toEqual(member)
    expect(assistant.chat(member).busy).toBe(true)
    // One turn at a time.
    expect(() => assistant.send(member, 'main', 'And?', () => {})).toThrow(InvalidInput)
    spec?.onEvent({ type: 'session', id: 's-1' })
    spec?.onEvent({ type: 'tool', name: 'mcp__souzu__list_board' })
    spec?.onEvent({ type: 'text', text: 'Two.' })
    claude.finish[0]?.({})
    await settle()
    expect(assistant.resolveToken(spec?.mcp.token ?? '')).toBeUndefined()
    expect(updates).toEqual<ChatUpdate[]>([
      { type: 'tool', name: 'mcp__souzu__list_board' },
      { type: 'text', text: 'Two.' },
      { type: 'done' },
    ])
    expect(assistant.chat(member)).toEqual({
      busy: false,
      messages: [
        { from: 'person', text: 'What waits in To Do?' },
        { from: 'assistant', text: 'Two.', tools: ['mcp__souzu__list_board'] },
      ],
    })
  })

  it('marks a conversation that read the web, holds a call for the person, and drops it at the end (D213)', async () => {
    const claude = chatting()
    const { assistant } = await setup({ claude: claude.runner })
    const me = person('admin')
    const updates: ChatUpdate[] = []
    assistant.send(me, 'main', 'Find the holidays', (u) => updates.push(u))
    const token = claude.specs[0]?.mcp.token ?? ''
    const guard = assistant.guard(token)
    expect(assistant.guard('another')).toBeUndefined()
    claude.specs[0]?.onEvent({ type: 'tool', name: 'mcp__souzu__list_roadmap' })
    expect(guard?.webbed()).toBe(false)
    claude.specs[0]?.onEvent({ type: 'tool', name: 'WebSearch' })
    expect(guard?.webbed()).toBe(true)

    const first = guard?.confirm('update_roadmap_settings', { holidays: [] })
    const asked = updates.find((u) => u.type === 'ask')
    expect(asked).toMatchObject({
      ask: { tool: 'update_roadmap_settings', input: { holidays: [] } },
    })
    const id = asked?.type === 'ask' ? asked.ask.id : ''
    expect(() => assistant.answer(person('admin', 'someone-else'), id, true)).toThrow(NotFound)
    assistant.answer(me, id, true)
    await expect(first).resolves.toBe(true)
    expect(updates).toContainEqual({ type: 'answer', id, answer: 'confirm' })

    // Still waiting when the turn ends: declined, and the token goes with the turn.
    const second = guard?.confirm('delete_item', { ref: 'SOU-1' })
    claude.finish[0]?.({})
    await expect(second).resolves.toBe(false)
    await settle()
    expect(assistant.guard(token)).toBeUndefined()
    expect(assistant.chat(me).messages[1]?.asks).toMatchObject([
      { tool: 'update_roadmap_settings', answer: 'confirm' },
      { tool: 'delete_item', answer: 'decline' },
    ])
    // A call that reaches the guard after the turn ended is declined at once.
    await expect(guard?.confirm('delete_item', { ref: 'SOU-2' })).resolves.toBe(false)

    // The page stays in what the model carries on with: the next turn is still webbed, until
    // the conversation starts over.
    assistant.send(me, 'main', 'Go on', () => {})
    expect(assistant.guard(claude.specs[1]?.mcp.token ?? '')?.webbed()).toBe(true)
    claude.finish[1]?.({})
    await settle()
    assistant.reset(me)
    assistant.send(me, 'main', 'Start over', () => {})
    expect(assistant.guard(claude.specs[2]?.mcp.token ?? '')?.webbed()).toBe(false)
  })

  it('carries the conversation on, keeps each person apart, and starts over on reset', async () => {
    const claude = chatting()
    const { assistant } = await setup({ claude: claude.runner })
    const a = person('admin', 'a')
    const b = person('member', 'b')
    assistant.send(a, 'main', 'one', () => {})
    claude.specs[0]?.onEvent({ type: 'session', id: 's-a' })
    claude.finish[0]?.({})
    await settle()
    assistant.send(a, 'main', 'two', () => {})
    expect(claude.specs[1]?.resume).toBe('s-a')
    expect(claude.specs[1]?.mcp.token).not.toBe(claude.specs[0]?.mcp.token)
    claude.finish[1]?.({})
    await settle()
    assistant.send(b, 'main', 'mine', () => {})
    expect(claude.specs[2]?.resume).toBeUndefined()
    expect(claude.specs[2]?.cwd).not.toBe(claude.specs[0]?.cwd)
    claude.finish[2]?.({})
    await settle()
    expect(assistant.chat(b).messages).toHaveLength(2)
    assistant.reset(a)
    expect(assistant.chat(a).messages).toEqual([])
    assistant.send(a, 'main', 'again', () => {})
    expect(claude.specs[3]?.resume).toBeUndefined()
  })

  it('stops a turn when the person leaves, and keeps a failure in the conversation', async () => {
    const claude = chatting()
    const { assistant } = await setup({ claude: claude.runner })
    const me = person('admin')
    const updates: ChatUpdate[] = []
    assistant.send(me, 'main', 'hi', (u) => updates.push(u))
    assistant.stop(me)
    await settle()
    expect(claude.stopped).toEqual([0])
    assistant.send(me, 'main', 'hi again', (u) => updates.push(u))
    claude.finish[1]?.({ error: 'Credit balance is too low' })
    await settle()
    expect(updates.at(-1)).toEqual({ type: 'done', error: 'Credit balance is too low' })
    expect(assistant.chat(me).messages.at(-1)).toEqual({
      from: 'assistant',
      text: 'Credit balance is too low',
      error: true,
    })
  })

  it('is held by the agent picked, or the first that can chat, and says why when none can', async () => {
    const codex: RunnerPort = {
      start: () => ({ exit: Promise.resolve({ code: 0, signal: null }), terminate() {} }),
    }
    const claude = chatting()
    const other = chatting()
    const { assistant, store } = await setup({ codex, claude: claude.runner, other: other.runner })
    const admin = person('admin')
    expect((await assistant.view(admin)).agents).toEqual(['claude', 'other'])
    const version = await assistant.save(admin, undefined, { agent: 'other', prompt: 'Be brief.' })
    expect((await store.latestSettings('assistant'))?.value).toEqual({
      agent: 'other',
      prompt: 'Be brief.',
    })
    assistant.send(admin, 'main', 'hi', () => {})
    expect(other.specs[0]?.instructions).toMatch(/^Be brief\./)
    // Only an agent that can chat, and only an admin.
    await expect(assistant.save(admin, version, { agent: 'codex' })).rejects.toThrow(InvalidInput)
    await expect(assistant.save(person('maintainer'), version, {})).rejects.toThrow(Forbidden)

    const { assistant: none } = await setup({ codex })
    expect(none.chat(admin).unavailable).toMatch(/No agent can be the assistant/)
    expect(() => none.send(admin, 'main', 'hi', () => {})).toThrow(InvalidInput)
  })
})
