import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import {
  archiveItems,
  Forbidden,
  importJira,
  InvalidInput,
  MAIN_BOARD,
  type Account,
  type Board,
} from '@souzu/core'
import { createSqliteStore, migrate, openDatabase, STORE_MIGRATIONS } from '@souzu/sqlite'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import type { LiveAgents } from './agent-settings'
import { createApp } from './app'
import { createApprovals } from './approvals'
import { configFileIn } from './config'
import { loadFlow } from './flow'
import { createLiveInstance, pollDefaultFor } from './instance'
import { createRunTokens } from './run-tokens'
import { applyImport } from './settings-export'
import { loadSecrets } from './secrets'
import type { StoreSettings } from './store-settings'
import { oneBoard } from './testing/one-board'
import { createLiveTracker, DEFAULT_TRACKER, readTrackerSettings } from './tracker-settings'

const actor = (access: Account['access']): Account => ({
  userId: 'u1',
  username: 'eli',
  displayName: 'Eli',
  access,
  disabled: false,
  createdAt: '2026-11-23T00:00:00.000Z',
})
const admin = actor('admin')

// A tracker plugin with a secret, resolved from the config folder like any other; it keeps
// the options it was built with where the test can see them.
const SECRET_TRACKER = `export default {
  name: 'secret-tracker',
  apiVersion: 1,
  tracker: (ctx, options) => {
    globalThis.builtWith = options
    return { list: async () => globalThis.onTracker ?? [] }
  },
  forms: {
    tracker: {
      fields: [
        { key: 'site', label: 'Site', type: 'text', required: true },
        { key: 'auth.token', label: 'Token', type: 'secret', required: true },
        { key: 'assignee', label: 'Assignee', type: 'select', narrows: true },
      ],
    },
  },
}
`
const builtWith = () => (globalThis as { builtWith?: unknown }).builtWith

const setup = async (blocked?: string, board: Board = MAIN_BOARD) => {
  let other = blocked
  const others: { name: string; place: string | undefined }[] = []
  const dir = mkdtempSync(join(tmpdir(), 'souzu-tracker-'))
  writeFileSync(join(dir, 'secret-tracker.mjs'), SECRET_TRACKER)
  const db = openDatabase(':memory:')
  migrate(db, STORE_MIGRATIONS)
  const clock = { now: () => new Date() }
  const store = createSqliteStore(db, clock)
  const flow = await loadFlow(store, { agents: [], defaultMaxAttempts: 3 })
  const instance = createLiveInstance(pollDefaultFor([DEFAULT_TRACKER.plugin]))
  const secrets = loadSecrets(dir)
  const live = await createLiveTracker(
    {
      store,
      board: () => board,
      flow,
      secrets,
      switched: () => instance.rebase(pollDefaultFor([live.current().plugin])),
      ctx: { clock, configDir: dir, dataDir: dir },
      storePlugin: '@souzu/sqlite',
      engineId: 'here',
      otherEngine: async () => other,
      otherBoards: () => others,
    },
    { settings: DEFAULT_TRACKER },
  )
  // From here on, another engine is seen on whatever tracker is checked.
  const block = (message: string) => {
    other = message
  }
  return { dir, store, instance, live, block, flow, others }
}

describe('the tracker a store never saved one to runs on (D131)', () => {
  it("is the store's plugin when that is a tracker too, and sqlite when it is not", async () => {
    const { dir, store } = await setup()
    writeFileSync(
      join(dir, 'both.mjs'),
      "export default { name: 'both', apiVersion: 1, store: () => ({}), tracker: () => ({}) }\n",
    )
    writeFileSync(
      join(dir, 'store-only.mjs'),
      "export default { name: 'store-only', apiVersion: 1, store: () => ({}) }\n",
    )
    const read = (plugin: string) => readTrackerSettings(store, loadSecrets(dir), dir, plugin)
    expect((await read('./both.mjs')).settings).toEqual({ plugin: './both.mjs', options: {} })
    expect((await read('./store-only.mjs')).settings).toEqual(DEFAULT_TRACKER)
  })
})

describe('the tracker settings (D105, D106)', () => {
  afterEach(() => {
    delete process.env['SOUZU_SECRET_KEY']
  })

  it('starts on sqlite, never saved, with its form', async () => {
    const { live } = await setup()
    expect(await live.view()).toMatchObject({
      plugin: '@souzu/sqlite',
      options: {},
      secretsSet: [],
      fields: [{ key: 'refPrefix', type: 'text' }],
      lookup: false,
    })
    expect((await live.view()).version).toBeUndefined()
  })

  it('a save swaps the tracker in use at once, while nothing is on the board', async () => {
    const { live } = await setup()
    expect(await live.save(admin, undefined, '@souzu/sqlite', { refPrefix: 'LAB' })).toBe(1)
    const item = await live.port.createItem({ title: 'first', body: '', status: 'refining' })
    expect(item.ref).toBe('LAB-1')
    await expect(live.save(admin, 1, '@souzu/sqlite', { refPrefix: 'NEW' })).rejects.toThrow(
      'the board still has items, and these settings change only on an empty board: LAB-1',
    )
    await expect(
      live.save(admin, 1, './secret-tracker.mjs', { site: 'a', auth: { token: 'secret-token-1' } }),
    ).rejects.toThrow(
      'empty the board before switching trackers; its items do not move over: LAB-1',
    )
    expect(live.current().options).toEqual({ refPrefix: 'LAB' })
  })

  it('the same options in another key order are the same tracker, items and all', async () => {
    const { live } = await setup()
    await live.save(admin, undefined, './secret-tracker.mjs', {
      site: 'a',
      auth: { token: 'secret-token-1' },
      x: 1,
    })
    ;(globalThis as { onTracker?: unknown }).onTracker = [{ ref: 'S-1', status: 'refining' }]
    try {
      await expect(
        live.save(admin, 1, './secret-tracker.mjs', { x: 1, auth: { token: '' }, site: 'a' }),
      ).resolves.toBe(2)
      await expect(
        live.save(admin, 2, './secret-tracker.mjs', { site: 'b', auth: { token: '' } }),
      ).rejects.toThrow(
        'the board still has items, and these settings change only on an empty board: S-1',
      )
    } finally {
      delete (globalThis as { onTracker?: unknown }).onTracker
    }
  })

  it('keeps a secret sealed in the store and never shows it; left blank, the one in use stays', async () => {
    const { dir, store, live } = await setup()
    await live.save(admin, undefined, './secret-tracker.mjs', {
      site: 'a',
      auth: { token: 'secret-token-1' },
    })
    const stored = JSON.stringify((await store.latestSettings('tracker'))?.value)
    expect(stored).not.toContain('secret-token-1')
    expect(stored).toContain('enc:v1:')
    expect(await live.view()).toMatchObject({
      options: { site: 'a', auth: {} },
      secretsSet: ['auth.token'],
    })
    expect(JSON.stringify(await live.view())).not.toContain('secret-token-1')

    await live.save(admin, 1, './secret-tracker.mjs', { site: 'a', auth: { token: '' } })
    expect(builtWith()).toEqual({ site: 'a', auth: { token: 'secret-token-1' } })
    expect(
      (await readTrackerSettings(store, loadSecrets(dir), dir, '@souzu/sqlite')).settings.options,
    ).toEqual({
      site: 'a',
      auth: { token: 'secret-token-1' },
    })
    process.env['SOUZU_SECRET_KEY'] = 'another key'
    await expect(
      readTrackerSettings(store, loadSecrets(dir), dir, '@souzu/sqlite'),
    ).rejects.toThrow('a saved secret cannot be opened')
  })

  it('a new token alone is the same tracker: no other engine to ask about, nothing to move', async () => {
    const { live, block } = await setup()
    await live.save(admin, undefined, './secret-tracker.mjs', {
      site: 'a',
      auth: { token: 'secret-token-1' },
    })
    block('another engine runs the rules on this project')
    await expect(
      live.save(admin, 1, './secret-tracker.mjs', { site: 'a', auth: { token: 'secret-token-2' } }),
    ).resolves.toBe(2)
    expect(builtWith()).toEqual({ site: 'a', auth: { token: 'secret-token-2' } })
    await expect(
      live.save(admin, 2, './secret-tracker.mjs', { site: 'b', auth: { token: '' } }),
    ).rejects.toThrow('another engine runs the rules on this project')
  })

  it('a field that only narrows whose items are taken changes with items on the board, unless another engine takes them (D133)', async () => {
    const { live, block } = await setup()
    await live.save(admin, undefined, './secret-tracker.mjs', {
      site: 'a',
      auth: { token: 'secret-token-1' },
    })
    ;(globalThis as { onTracker?: unknown }).onTracker = [{ ref: 'S-1', status: 'refining' }]
    try {
      await expect(
        live.save(admin, 1, './secret-tracker.mjs', {
          site: 'a',
          auth: { token: '' },
          assignee: 'eli',
        }),
      ).resolves.toBe(2)
      expect(builtWith()).toMatchObject({ assignee: 'eli' })
      block('another engine runs the rules on this project')
      await expect(
        live.save(admin, 2, './secret-tracker.mjs', {
          site: 'a',
          auth: { token: '' },
          assignee: 'amy',
        }),
      ).rejects.toThrow('another engine runs the rules on this project')
    } finally {
      delete (globalThis as { onTracker?: unknown }).onTracker
    }
  })

  it('refuses what it cannot run on, saying why, and keeps the tracker in use', async () => {
    const { live } = await setup('another engine runs the rules on this project')
    await expect(
      live.save(admin, undefined, './secret-tracker.mjs', { site: 'a' }),
    ).rejects.toThrow('Token is required')
    await expect(
      live.save(admin, undefined, '@souzu/sqlite', { refPrefix: 'lower' }),
    ).rejects.toBeInstanceOf(InvalidInput)
    await expect(live.save(admin, undefined, '@souzu/nothing-here', {})).rejects.toBeInstanceOf(
      InvalidInput,
    )
    await expect(
      live.save(admin, undefined, './secret-tracker.mjs', {
        site: 'a',
        auth: { token: 'secret-token-1' },
      }),
    ).rejects.toThrow('another engine runs the rules on this project')
    expect(live.current()).toEqual(DEFAULT_TRACKER)
  })

  it('refuses a looked-up value the place it now points at does not have, e.g. a type of another project', async () => {
    const { dir, live } = await setup()
    writeFileSync(
      join(dir, 'lookup-tracker.mjs'),
      `export default {
  name: 'lookup-tracker',
  apiVersion: 1,
  tracker: () => ({ list: async () => [] }),
  forms: {
    tracker: {
      fields: [
        { key: 'site', label: 'Site', type: 'text', required: true },
        { key: 'type', label: 'Issue type', type: 'select', required: true },
      ],
      choices: async (o) => ({ type: (o.site === 'a' ? ['1', '2'] : ['3']).map((value) => ({ value, label: value })) }),
    },
  },
}
`,
    )
    expect(
      await live.save(admin, undefined, './lookup-tracker.mjs', { site: 'a', type: '2' }),
    ).toBe(1)
    await expect(
      live.save(admin, 1, './lookup-tracker.mjs', { site: 'b', type: '2' }),
    ).rejects.toThrow('Issue type: 2 is not one to pick here, look it up again')
    expect(live.current().options).toEqual({ site: 'a', type: '2' })
    expect(await live.save(admin, 1, './lookup-tracker.mjs', { site: 'b', type: '3' })).toBe(2)
  })

  it('only an admin changes it', async () => {
    const { live } = await setup()
    await expect(
      live.save(actor('maintainer'), undefined, '@souzu/sqlite', {}),
    ).rejects.toBeInstanceOf(Forbidden)
    await expect(live.choices(actor('member'), '@souzu/sqlite', {})).rejects.toBeInstanceOf(
      Forbidden,
    )
  })

  it('a new tracker brings its own poll default unless one was saved', async () => {
    const { instance, live } = await setup()
    expect(instance.current().pollSeconds).toBe(5)
    instance.rebase(pollDefaultFor(['@souzu/jira-cloud']))
    expect(instance.current().pollSeconds).toBe(30)
    await live.save(admin, undefined, '@souzu/sqlite', { refPrefix: 'LAB' })
    expect(instance.current().pollSeconds).toBe(5)
  })
})

describe('acceptance criteria on the Tracker page (D232)', () => {
  it('a local board has them once turned on, and keeps what was written while off', async () => {
    const { live } = await setup()
    expect(await live.planning()).toMatchObject({ localCriteria: true })
    const { ref } = await live.port.createItem({ title: 'Login page', body: '', status: 'to-do' })
    expect((await live.port.get(ref)).sections).toBeUndefined()
    const on = await live.savePlanning(admin, undefined, { acceptanceCriteria: true })
    expect(await live.planning()).toMatchObject({ acceptanceCriteria: true })
    const { version, sections } = await live.port.get(ref)
    const id = sections?.[0]?.id ?? ''
    await live.port.updateItem(ref, version, { sections: { [id]: '- fast' } })
    const off = await live.savePlanning(admin, on, { acceptanceCriteria: false })
    expect((await live.port.get(ref)).sections).toBeUndefined()
    await live.savePlanning(admin, off, { acceptanceCriteria: true })
    expect((await live.port.get(ref)).sections?.[0]?.body).toBe('- fast')
    await expect(
      live.savePlanning(admin, off + 1, { acceptanceCriteria: 'yes' }),
    ).rejects.toBeInstanceOf(InvalidInput)
  })
})

describe('planning through the user MCP (D57, D237)', () => {
  it('saves what is given, reads it back, and refuses what makes no sense', async () => {
    const { store, live, flow } = await setup()
    const app = createApp({
      clock: { now: () => new Date() },
      boards: oneBoard({ tracker: live.port, store, flow, trackerSettings: live }),
      store,
      instance: createLiveInstance({ pollSeconds: 5 }),
      storeSettings: {} as StoreSettings,
      agentSettings: { blocked: () => new Set<string>() } as unknown as LiveAgents,
      approvals: createApprovals({ now: () => new Date() }, async () => {}),
      tokens: createRunTokens(),
    })
    const client = new Client({ name: 'test', version: '0' })
    await client.connect(
      new StreamableHTTPClientTransport(new URL('http://localhost/mcp'), {
        fetch: (url, init) => Promise.resolve(app.request(String(url), init)),
      }),
    )
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const res = await client.callTool({ name, arguments: args })
      const said = (res.content as { text: string }[])[0]?.text ?? ''
      if (res.isError) throw new Error(said)
      return JSON.parse(said) as { version: number }
    }
    const first = await call('update_planning', { sprintWeeks: 2, estimates: 'sizes' })
    const second = await call('update_planning', {
      version: first.version,
      acceptanceCriteria: true,
    })
    expect(await call('get_planning')).toEqual({
      version: second.version,
      sprintWeeks: 2,
      estimates: 'sizes',
      acceptanceCriteria: true,
      localSprints: true,
      localCriteria: true,
      takesEstimates: true,
    })
    const { version } = second
    await expect(call('update_planning', { version, sprintWeeks: 9 })).rejects.toThrow('1 to 8')
    await expect(
      call('update_planning', { version, estimates: [{ label: 'S', points: -1 }] }),
    ).rejects.toThrow('S needs its points')
    await call('update_planning', { version, sprintWeeks: null })
    expect(await call('get_planning')).not.toHaveProperty('sprintWeeks')
    // The tracker saved from there keeps the rest.
    await call('update_tracker', { version: version + 1, plugin: '@souzu/sqlite', options: {} })
    expect(await call('get_planning')).toMatchObject({ estimates: 'sizes' })
  })
})

describe('an item handed back by a change', () => {
  it('carries everything kept beside it, whichever of it was changed', async () => {
    const { live } = await setup()
    await live.savePlanning(admin, undefined, { acceptanceCriteria: true })
    const { port } = live
    const { ref } = await port.createItem({ title: 'Login page', body: '', status: 'to-do' })
    const first = await port.createEpic?.('Payments')
    const second = await port.createEpic?.('Accounts')
    await port.setEpic?.(ref, first?.ref)
    await port.setEstimate?.(ref, 3)
    await port.setDueDate?.(ref, '2026-12-31')
    const changes = [
      () => port.setDueDate?.(ref, '2027-01-15'),
      () => port.setEstimate?.(ref, 5),
      () => port.setEpic?.(ref, second?.ref),
      () => port.assign?.(ref, undefined),
      () => port.addLabel(ref, 'hold'),
    ]
    for (const change of changes) {
      const handed = await change()
      expect(handed?.epic).toBeDefined()
      expect(handed).toEqual(await port.get(ref))
    }
  })
})

describe('estimates on the Planning page (D236)', () => {
  it('keeps the points whatever the scale, one typed too', async () => {
    const { live } = await setup()
    const { ref } = await live.port.createItem({ title: 'Login page', body: '', status: 'to-do' })
    await live.port.setEstimate?.(ref, 3)
    const save = (expected: number | undefined, estimates: unknown) =>
      live.savePlanning(admin, expected, { estimates })
    const sizes = await save(undefined, 'sizes')
    expect(await live.planning()).toMatchObject({ estimates: 'sizes', takesEstimates: true })
    const own = await save(sizes, 'L=8, S=1')
    expect(live.current().estimates).toEqual([
      { label: 'S', points: 1 },
      { label: 'L', points: 8 },
    ])
    expect((await live.port.get(ref)).estimate).toBe(3)
    await expect(save(own, 'S, M')).rejects.toThrow('S needs its points')
    await save(own, 'points')
    expect(await live.planning()).not.toHaveProperty('estimates')
  })
})

describe('sprints of souzu’s own on the Tracker page (D201)', () => {
  it('a local board has a backlog from the start, and keeps its cards when sprints go on and off', async () => {
    const { store, live } = await setup()
    expect(await live.planning()).toMatchObject({ localSprints: true })
    expect((await live.port.sprints?.())?.map((s) => s.board)).toEqual([true])
    const made = await live.port.createItem({ title: 'Login page', body: '', status: 'to-do' })
    let version = await live.savePlanning(admin, undefined, { sprintWeeks: 2 })
    expect(await live.planning()).toMatchObject({ sprintWeeks: 2 })
    expect((await store.sprints()).map((s) => [s.name, s.state])).toEqual([
      ['Board', 'closed'],
      ['Sprint 1', 'active'],
    ])
    expect((await live.port.list('item', ['to-do'])).map((i) => i.ref)).toEqual([made.ref])
    // Neither the tracker saved again nor the same length starts anything new (D237).
    version = await live.save(admin, version, '@souzu/sqlite', {})
    expect(await live.planning()).toMatchObject({ sprintWeeks: 2 })
    await live.savePlanning(admin, version, { sprintWeeks: 2 })
    expect(await store.sprints()).toHaveLength(2)
    await live.savePlanning(admin, version + 1, { sprintWeeks: null })
    expect((await live.port.sprints?.())?.map((s) => s.board)).toEqual([true])
    expect((await live.port.list('item', ['to-do'])).map((i) => i.ref)).toEqual([made.ref])
  })

  it('a switch to another tracker counts the backlog as cards left behind', async () => {
    const { live } = await setup()
    const made = await live.port.createItem({ title: 'Later', body: '', status: 'to-do' })
    await live.port.moveToSprint?.([made.ref], undefined)
    expect(await live.port.list('item', ['to-do'])).toEqual([])
    await expect(
      live.save(admin, undefined, '@souzu/sqlite', { refPrefix: 'NEW' }),
    ).rejects.toThrow(made.ref)
  })

  it('refuses a length out of 1 to 8 weeks, and sprints on a tracker that runs its own', async () => {
    const { dir, live } = await setup()
    await expect(live.savePlanning(admin, undefined, { sprintWeeks: 0 })).rejects.toBeInstanceOf(
      InvalidInput,
    )
    await expect(live.savePlanning(admin, undefined, { sprintWeeks: 1.5 })).rejects.toBeInstanceOf(
      InvalidInput,
    )
    writeFileSync(
      join(dir, 'sprinting.mjs'),
      "export default { name: 'sprinting', apiVersion: 1, tracker: () => ({ list: async () => [], sprints: async () => [] }) }\n",
    )
    const at = await live.save(admin, undefined, './sprinting.mjs', {})
    await expect(live.savePlanning(admin, at, { sprintWeeks: 2 })).rejects.toThrow(
      'runs its own sprints',
    )
    expect(await live.planning()).toMatchObject({ localSprints: false })
  })
})

// What the board shows is not every card: the backlog, a sprint not under way and the archive
// are left out of port.
describe('a change that would lose cards off the board (D241)', () => {
  const places = ['backlog', 'a planned sprint', 'archive'] as const
  const withCardIn = async (place: (typeof places)[number]) => {
    const t = await setup()
    if (place === 'a planned sprint')
      await t.live.savePlanning(admin, undefined, { sprintWeeks: 2 })
    const { ref } = await t.live.port.createItem({
      title: 'Later',
      body: '',
      status: 'ready-to-split',
      backlog: true,
    })
    if (place === 'a planned sprint')
      await t.live.port.moveToSprint?.([ref], (await t.live.port.createSprint?.({}))?.id)
    if (place === 'archive') await archiveItems({ tracker: t.live.port, store: t.store }, [ref])
    expect(await t.live.port.list('item', ['ready-to-split'])).toEqual([])
    return { ...t, ref }
  }
  const importInto = (
    { dir, store, flow, live }: Awaited<ReturnType<typeof setup>>,
    file: Record<string, unknown>,
    ...picks: string[]
  ) => {
    writeFileSync(configFileIn(dir), '{ "dataDir": "." }')
    return applyImport(
      {
        store,
        secrets: loadSecrets(dir),
        configDir: dir,
        storePlugin: '@souzu/sqlite',
        probeTracker: async () => undefined,
        boards: { all: () => [{ board: MAIN_BOARD, store, flow, tracker: live, engine: {} }] },
      } as unknown as Parameters<typeof applyImport>[0],
      admin,
      { souzu: 'settings', version: 1, plugins: [], ...file },
      picks,
      {},
    )
  }
  const without = (raw: unknown, id: string) => {
    const flow = structuredClone(raw) as { workflow: { statuses: { id: string }[] } }
    flow.workflow.statuses = flow.workflow.statuses.filter((s) => s.id !== id)
    return { ...flow, rules: [] }
  }

  it.each(places)('a station cannot be dropped under a card in %s', async (place) => {
    const t = await withCardIn(place)
    const next = without(t.flow.saved().flow, 'ready-to-split')
    await expect(
      t.flow.save({ tracker: t.live.every, store: t.store }, admin, undefined, next),
    ).rejects.toThrow(t.ref)
    await expect(
      importInto(t, { flows: { main: { name: 'Main', flow: next } } }, 'flow@main'),
    ).rejects.toThrow(t.ref)
    // The tracker in the same file is the one in use, so its cards stay on the flow's stations.
    const main = { name: 'Main', plugin: '@souzu/sqlite', options: {} }
    await expect(
      importInto(
        t,
        { flows: { main: { name: 'Main', flow: next } }, trackers: { main } },
        'flow@main',
        'tracker@main',
      ),
    ).rejects.toThrow(t.ref)
  })

  it('the Workflow page and the user MCP ask about them too', async () => {
    const { live, flow, store, ref } = await withCardIn('backlog')
    const parts = oneBoard({ tracker: live.port, store, flow, trackerSettings: live })
    const runtime = parts.all()[0]
    if (runtime !== undefined) runtime.tracker = live
    const app = createApp({
      clock: { now: () => new Date() },
      boards: parts,
      store,
      instance: createLiveInstance({ pollSeconds: 5 }),
      storeSettings: {} as StoreSettings,
      agentSettings: {} as LiveAgents,
      approvals: createApprovals({ now: () => new Date() }, async () => {}),
      tokens: createRunTokens(),
    })
    const next = without(flow.saved().flow, 'ready-to-split')
    const saved = await app.request('/api/boards/main/flow', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ flow: next }),
    })
    expect(saved.status).toBe(400)
    expect(((await saved.json()) as { error: string }).error).toContain(ref)
    const client = new Client({ name: 'test', version: '0' })
    await client.connect(
      new StreamableHTTPClientTransport(new URL('http://localhost/mcp'), {
        fetch: (url, init) => Promise.resolve(app.request(String(url), init)),
      }),
    )
    const answer = await client.callTool({ name: 'update_flow', arguments: { flow: next } })
    expect(answer.isError).toBe(true)
    expect(JSON.stringify(answer.content)).toContain(ref)
  })

  it.each(places)(
    'a settings import cannot switch the tracker under a card in %s',
    async (place) => {
      const t = await withCardIn(place)
      const options = { site: 'x', auth: { token: 't' } }
      const trackers = { main: { name: 'Main', plugin: './secret-tracker.mjs', options } }
      await expect(importInto(t, { trackers }, 'tracker@main')).rejects.toThrow(t.ref)
    },
  )
})

describe('where the cards of a Jira export land (D229)', () => {
  const choices = (to: 'board' | 'backlog') => ({
    csv: 'Issue key,Summary,Issue Type,Status\nKAN-1,One,Task,To Do\n',
    types: {},
    statuses: {},
    fields: [],
    to,
  })

  it('on the board between two sprints is the next one, which the board shows (D234)', async () => {
    const { live, flow, store } = await setup()
    await live.savePlanning(admin, undefined, { sprintWeeks: 2 })
    await live.port.completeSprint?.((await live.port.sprints?.())?.[0]?.id ?? '')
    const next = await live.port.createSprint?.({})
    await importJira({ tracker: live.port, store }, flow.current(), admin, choices('board'))
    expect((await live.port.sprintItems?.(next?.id ?? ''))?.map((i) => i.ref)).toEqual(['KAN-1'])
  })

  it('in the backlog is never on the board on the way there, for an agent to take', async () => {
    const { live, flow, store } = await setup()
    const seen: string[][] = []
    const tracker = Object.assign(Object.create(live.port) as typeof live.port, {
      createItem: async (item: Parameters<typeof live.port.createItem>[0]) => {
        const made = await live.port.createItem(item)
        seen.push((await live.port.list('item', ['to-do'])).map((i) => i.ref))
        return made
      },
    })
    await importJira({ tracker, store }, flow.current(), admin, choices('backlog'))
    expect(seen).toEqual([[]])
    expect((await live.port.plan?.('done'))?.at(-1)?.items.map((i) => i.ref)).toEqual(['KAN-1'])
  })
})

describe('epics of souzu’s own (D207)', () => {
  it('a local board keeps them, and its items carry them under the backlog cut too', async () => {
    const { live } = await setup()
    const epic = await live.port.createEpic!('Billing')
    const made = await live.port.createItem({ title: 'Invoice', body: '', status: 'to-do' })
    await live.port.setEpic!(made.ref, epic.ref)
    expect((await live.port.list('item', ['to-do']))[0]?.epic).toEqual(epic)
    expect((await live.port.plan!('done'))[0]?.items[0]?.epic).toEqual(epic)
  })

  it('a tracker with epics of its own keeps those', async () => {
    const { dir, live } = await setup()
    writeFileSync(
      join(dir, 'epics.mjs'),
      "export default { name: 'epics', apiVersion: 1, tracker: () => ({ list: async () => [], epics: async () => [{ ref: 'J-1', title: 'Theirs' }], setEpic: async () => ({}) }) }\n",
    )
    await live.save(admin, undefined, './epics.mjs', {})
    expect(await live.port.epics?.()).toEqual([{ ref: 'J-1', title: 'Theirs' }])
    expect('createEpic' in live.port).toBe(false)
  })

  it('on a board fed by issues that nest, an epic is an issue over there too', async () => {
    const { dir, live, store } = await setup()
    writeFileSync(
      join(dir, 'nesting.mjs'),
      `export default { name: 'nesting', apiVersion: 1, source: () => ({
  list: async () => [], get: async () => undefined, comment: async () => {}, close: async () => {}, reopen: async () => {},
  createIssue: async (title) => ({ key: 'https://example.test/7', name: '#7', url: 'https://example.test/7', title, body: '', closed: false, assignees: [] }),
  retitle: async () => {}, setParent: async () => {},
}) }\n`,
    )
    await live.save(admin, undefined, './nesting.mjs', {})
    await live.port.createEpic!('Billing')
    expect(await store.epics()).toEqual([
      { ref: 'EPIC-1', title: 'Billing', issue: 'https://example.test/7' },
    ])
  })
})

describe('what a closed sprint held (D219, D221)', () => {
  it('still counts under its epic, and every move of it is kept', async () => {
    const { live, store } = await setup()
    await live.savePlanning(admin, undefined, { sprintWeeks: 2 })
    const epic = await live.port.createEpic!('Billing')
    const made = await live.port.createItem({ title: 'Invoice', body: '', status: 'to-do' })
    await live.port.setEpic!(made.ref, epic.ref)
    await live.port.transition(made.ref, 'to-do', 'done')
    const [sprint] = (await live.port.sprints!()) ?? []
    await live.port.completeSprint!(sprint?.id ?? '')
    expect(await live.port.list('item', ['done'])).toEqual([])
    const under = await live.port.itemsUnder!([epic.ref], ['to-do', 'done'])
    expect(under.map((i) => [i.ref, i.status])).toEqual([[made.ref, 'done']])
    const history = (await store.statusHistory([made.ref]))[made.ref]
    expect(history?.map((h) => h.status)).toEqual(['to-do', 'done'])
    await live.port.archive!([made.ref])
    expect(await live.port.itemsUnder!([epic.ref], ['done'])).toEqual([])
  })
})

describe('assignees of souzu’s own (D218)', () => {
  it('a local board hands items to its accounts, and they carry it with their epic', async () => {
    const { live, store } = await setup()
    const amy = await store.createAccount({ username: 'amy', displayName: 'Amy', access: 'member' })
    expect(await live.port.people?.()).toEqual([{ id: amy.userId, name: 'Amy' }])
    const made = await live.port.createItem({ title: 'Invoice', body: '', status: 'to-do' })
    const epic = await live.port.createEpic!('Billing')
    await live.port.setEpic!(made.ref, epic.ref)
    const amys = { assignee: amy.userId, assigneeName: 'Amy', epic }
    expect(await live.port.assign!(made.ref, amy.userId)).toMatchObject(amys)
    expect((await live.port.plan!('done'))[0]?.items[0]).toMatchObject(amys)
  })

  it('a tracker with assignees of its own, and a board fed by issues, keep theirs', async () => {
    const { dir, live, store } = await setup()
    await store.createAccount({ username: 'amy', displayName: 'Amy', access: 'member' })
    writeFileSync(
      join(dir, 'assigns.mjs'),
      "export default { name: 'assigns', apiVersion: 1, tracker: () => ({ list: async () => [], people: async () => [{ id: 'j', name: 'Theirs' }], assign: async () => ({}) }) }\n",
    )
    await live.save(admin, undefined, './assigns.mjs', {})
    expect(await live.port.people?.()).toEqual([{ id: 'j', name: 'Theirs' }])
    writeFileSync(
      join(dir, 'peopled.mjs'),
      `export default { name: 'peopled', apiVersion: 1, source: () => ({
  list: async () => [], get: async () => undefined, comment: async () => {}, close: async () => {}, reopen: async () => {},
}) }\n`,
    )
    await live.save(admin, 1, './peopled.mjs', {})
    expect('assign' in live.port).toBe(false)
    expect('people' in live.port).toBe(false)
  })
})

describe('a board fed by issues plans like any local board (D204)', () => {
  const ISSUES = `
const issue = (n, closed) => ({ key: 'https://example.test/' + n, name: '#' + n, url: 'https://example.test/' + n, title: 'Issue ' + n, body: '', closed, assignees: [] })
export default {
  name: 'issues',
  apiVersion: 1,
  source: () => ({
    place: 'example.test/a',
    list: async () => (globalThis.openIssues ?? []).map((n) => issue(n, false)),
    get: async (key) => {
      const n = Number(key.split('/').pop())
      return { issue: issue(n, !(globalThis.openIssues ?? []).includes(n)), comments: [] }
    },
    comment: async () => {},
    close: async () => {},
    reopen: async () => {},
  }),
}
`
  const open = (numbers: number[]) => {
    ;(globalThis as { openIssues?: number[] }).openIssues = numbers
  }

  it('brings new issues into the backlog, and still follows one closed while it sits there', async () => {
    const { dir, live } = await setup()
    writeFileSync(join(dir, 'issues.mjs'), ISSUES)
    await live.save(admin, undefined, './issues.mjs', {})
    expect(await live.planning()).toMatchObject({ localSprints: true })
    open([1])
    await live.sync((_, e) => {
      throw e
    })
    const all = ['to-do', 'done']
    expect(await live.port.list('item', all)).toEqual([])
    const backlog = ((await live.port.plan?.('done')) ?? []).at(-1)
    expect(backlog?.sprint).toBeUndefined()
    expect(backlog?.items.map((i) => i.title)).toEqual(['Issue 1'])
    const ref = backlog?.items[0]?.ref ?? ''
    // Closed over there while it waits in the backlog: it still goes to done, and off the
    // backlog with it, as a done item does.
    open([])
    await live.sync((_, e) => {
      throw e
    })
    expect((await live.port.get(ref)).status).toBe('done')
    expect(((await live.port.plan?.('done')) ?? []).at(-1)?.items).toEqual([])
  })

  it('is refused the issues another board brings in, which both would bring in again each round', async () => {
    const { dir, live, others } = await setup()
    writeFileSync(join(dir, 'issues.mjs'), ISSUES)
    others.push({ name: 'Ops', place: 'example.test/a' })
    await expect(live.save(admin, undefined, './issues.mjs', {})).rejects.toThrow(
      'board Ops already brings in the issues of example.test/a',
    )
    expect(live.sourced()).toBe(false)
    others[0]!.place = 'example.test/b'
    await live.save(admin, undefined, './issues.mjs', {})
    expect(live.place()).toBe('example.test/a')
    // Two that got there before this was refused bring nothing in.
    others[0]!.place = 'example.test/a'
    await expect(live.sync(() => {})).rejects.toThrow('board Ops already brings in')
  })

  it('runs sprints when the Tracker page turns them on', async () => {
    const { dir, live } = await setup()
    writeFileSync(join(dir, 'issues.mjs'), ISSUES)
    await live.savePlanning(admin, await live.save(admin, undefined, './issues.mjs', {}), {
      sprintWeeks: 2,
    })
    expect(await live.planning()).toMatchObject({ sprintWeeks: 2 })
  })
})

// A tracker with statuses of its own, as Jira has, and items by type.
const KEYED = `export default {
  name: 'keyed', apiVersion: 1,
  tracker: (ctx, options) => ({
    sprints: async () => undefined,
    listStatuses: async (kind) => globalThis.keyedStatuses[kind],
    list: async (kind, statuses) => (kind === 'task' ? [] : globalThis.keyedItems)
      .filter((i) => options.types.includes(i.type))
      .map((i) => ({ ...i, kind, labels: [], status: ctx.statuses.fromTracker('item', i.key) }))
      .filter((i) => statuses.includes(i.status)),
  }),
  forms: { tracker: { fields: [
    { key: 'types', label: 'Types', type: 'select', multiple: true, required: true, scopes: true },
  ] } },
}
`
const STATIONS =
  'To Do,Refining,Ready to Split,Needs Answers,Split Review,In Progress,In Review,Blocked,Done'
const STEPS = 'To Do,In Progress,In Review,Manual,Done'
const keyed = (names: string) => names.split(',').map((name, i) => ({ key: String(i + 1), name }))

describe('connecting a tracker with statuses of its own (D224)', () => {
  const connect = async (item: string, task: string) => {
    const g = globalThis as Record<string, unknown>
    g['keyedStatuses'] = { item: keyed(item), task: keyed(task) }
    g['keyedItems'] = [
      { ref: 'K-1', type: 'story', key: '1' },
      { ref: 'K-2', type: 'bug', key: '2' },
    ]
    const made = await setup()
    await made.store.setPaused(false)
    writeFileSync(join(made.dir, 'keyed.mjs'), KEYED)
    await made.live.save(admin, undefined, './keyed.mjs', { types: ['story', 'bug'] })
    return made
  }

  it('keys the stations of the same name, so cards show in their columns, and leaves the rest to a person', async () => {
    const { live, flow, store } = await connect('To Do,IN PROGRESS,Shipped', 'To Do,Done')
    expect((await live.port.list('item', ['to-do', 'in-progress'])).map((i) => i.status)).toEqual([
      'to-do',
      'in-progress',
    ])
    expect(flow.unmatched).toContain('in-review')
    expect(flow.unmatched).toContain('task manual')
    expect(flow.unmatched).not.toContain('in-progress')
    expect(await store.isPaused()).toBe(false)
  })

  it('pauses the engine when all matched, so agents do not take up cards unasked', async () => {
    const { flow, store } = await connect(STATIONS, STEPS)
    expect(flow.unmatched).toEqual([])
    expect(await store.isPaused()).toBe(true)
  })

  it('takes another type, or drops one, with items there as long as each of them stays (D226)', async () => {
    const { live } = await connect(STATIONS, STEPS)
    await expect(live.save(admin, 1, './keyed.mjs', { types: ['story'] })).rejects.toThrow(
      'these items would leave the board, so finish or move them first: K-2',
    )
    expect(await live.save(admin, 1, './keyed.mjs', { types: ['story', 'bug', 'chore'] })).toBe(2)
    expect(await live.save(admin, 2, './keyed.mjs', { types: ['bug', 'story'] })).toBe(3)
  })
})
