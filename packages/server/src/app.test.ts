import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import {
  BOARD_SPRINT,
  createStatusMap,
  withArchive,
  withLocalSprints,
  withLocalAssignees,
  withLocalDueDates,
  withLocalCriteria,
  withStatusHistory,
  withLocalEpics,
  MAIN_BOARD,
  withLocalEstimates,
  type SprintDetail,
  type Statistics,
  type StatusChange,
  type StatusMapping,
  type StorePort,
  type TrackerPort,
  type WorkUnit,
  type Workflow,
} from '@souzu/core'
import {
  createSqliteStore,
  createSqliteTracker,
  migrate,
  openDatabase,
  STORE_MIGRATIONS,
  TRACKER_MIGRATIONS,
} from '@souzu/sqlite'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { createLiveInstance } from './instance'
import type { LiveAgents } from './agent-settings'
import { createApprovals } from './approvals'
import type { StoreSettings } from './store-settings'
import type { LiveTracker } from './tracker-settings'

// The Tracker page is tested on its own; these pin the tracker they are handed.
// A board on a tracker of its own: no source, so a move to done leaves nothing anywhere.
const PINNED = {
  current: () => ({ plugin: '@souzu/sqlite', options: {}, sprintWeeks: 2 }),
  sourced: () => false,
  closingDraft: async () => undefined,
  chooseClosing: async () => {},
} as unknown as LiveTracker
const STORE_PAGE = {} as StoreSettings
const AGENTS = { blocked: () => new Set<string>() } as unknown as LiveAgents
const APPROVALS = createApprovals({ now: () => new Date() }, async () => {})
import { createApp } from './app'
import { createLiveFlow, DEFAULT_FLOW, defaultFlow, loadFlow } from './flow'
import { TEMPLATES } from './prompts'
import { createRunTokens } from './run-tokens'
import type { SettingsIO } from './settings-export'
import { oneBoard } from './testing/one-board'

const mapping: StatusMapping = {
  item: { refining: 'Refining', 'ready-to-split': 'Ready to Split', done: 'Done' },
  task: { 'to-do': 'To Do', manual: 'Manual', done: 'Done' },
}
const statuses = createStatusMap(mapping)
const workflow: Workflow = {
  statuses: [
    { id: 'refining', name: 'Refining', colour: 'violet', outcomes: [] },
    { id: 'ready-to-split', name: 'Ready to Split', colour: 'lime', outcomes: [] },
    { id: 'done', name: 'Done', colour: 'emerald', outcomes: [] },
  ],
  roles: { entry: 'refining', failure: 'done', done: 'done' },
}

// The real sqlite tracker in memory: the server is tested against a tracker that keeps
// the TrackerPort contract, not a hand-written fake that drifts from it.
const memoryTracker = (): ReturnType<typeof createSqliteTracker> => {
  const db = openDatabase(':memory:')
  migrate(db, TRACKER_MIGRATIONS)
  return createSqliteTracker(
    { clock: { now: () => new Date() }, configDir: '', dataDir: '', statuses },
    db,
    'M',
  )
}

const memoryStore = (): ReturnType<typeof createSqliteStore> => {
  const db = openDatabase(':memory:')
  migrate(db, STORE_MIGRATIONS)
  return createSqliteStore(db, { now: () => new Date() })
}

// A flow already parsed, with no rules.
const liveFlow = (statuses: StatusMapping) =>
  createLiveFlow(
    { agents: [], defaultMaxAttempts: 3 },
    { flow: { workflow, statuses, rules: [], holdLabel: 'hold' }, raw: {} },
  )

// sprintWeeks: a board running sprints of souzu's own (D201).
const appWith = (
  sprintWeeks?: number,
  agentSettings: LiveAgents = AGENTS,
  // A tracker of its own made of the board's, e.g. one with a backlog to turn on.
  wrap: (tracker: TrackerPort, store: StorePort) => TrackerPort = (t) => t,
): ReturnType<typeof createApp> => {
  const store = memoryStore()
  const clock = { now: () => new Date() }
  const own = withLocalEpics(memoryTracker(), store)
  const tracker = wrap(
    withArchive(
      sprintWeeks === undefined
        ? own
        : withLocalSprints(own, store, clock, true, () => workflow.statuses.map((s) => s.id)),
      store,
      clock,
    ),
    store,
  )
  return createApp({
    clock: { now: () => new Date() },
    boards: oneBoard({ tracker, store, flow: liveFlow(mapping), trackerSettings: PINNED }),
    store: memoryStore(),
    instance: createLiveInstance({ pollSeconds: 5 }),
    storeSettings: STORE_PAGE,
    agentSettings,
    approvals: APPROVALS,
    tokens: createRunTokens(),
  })
}

describe('items on the board', () => {
  it('a created item shows up in the refining column', async () => {
    const app = appWith()
    const created = await app.request('/api/boards/main/items', {
      method: 'POST',
      body: JSON.stringify({ title: 'Login page', body: '' }),
    })
    expect(created.status).toBe(201)

    const board = (await (await app.request('/api/boards/main/board')).json()) as {
      columns: { status: string; displayName: string; colour: string; items: WorkUnit[] }[]
    }
    expect(
      board.columns.map((c) => [c.status, c.displayName, c.colour, c.items.map((i) => i.title)]),
    ).toEqual([
      ['refining', 'Refining', 'violet', ['Login page']],
      ['ready-to-split', 'Ready to Split', 'lime', []],
      ['done', 'Done', 'emerald', []],
    ])
  })

  it('narrows the board to the people picked in the query (D144)', async () => {
    const app = appWith()
    await app.request('/api/boards/main/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Nobody’s', body: '' }),
    })
    const titles = async (query: string) =>
      (
        (await (await app.request(`/api/boards/main/board${query}`)).json()) as {
          columns: { items: { title: string }[] }[]
        }
      ).columns.flatMap((c) => c.items.map((i) => i.title))
    expect(await titles('')).toEqual(['Nobody’s'])
    expect(await titles('?unassigned=1')).toEqual(['Nobody’s'])
    expect(await titles('?person=amy')).toEqual([])
    expect(await titles('?person=amy&unassigned=1')).toEqual(['Nobody’s'])
  })
})

const BOARD_SPRINT_ROW = {
  id: BOARD_SPRINT,
  name: 'Board',
  goal: '',
  state: 'active' as const,
  board: true as const,
}

describe('sprints and the backlog (D201)', () => {
  const json = (body: unknown) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const titles = async (app: ReturnType<typeof createApp>) =>
    (
      (await (await app.request('/api/boards/main/board')).json()) as {
        columns: { items: { title: string }[] }[]
      }
    ).columns.flatMap((c) => c.items.map((i) => i.title))

  it("offers to turn the tracker's backlog on where it has neither, and then keeps one (D214)", async () => {
    let on = false
    const app = appWith(undefined, AGENTS, (t) =>
      Object.assign(Object.create(t) as TrackerPort, {
        sprints: async () => (on ? [{ ...BOARD_SPRINT_ROW }] : undefined),
        enableBacklog: async () => {
          on = true
        },
      }),
    )
    const board = async () =>
      (await (await app.request('/api/boards/main/board')).json()) as {
        backlogOff?: boolean
        planning?: string
      }
    expect(await board()).toMatchObject({ backlogOff: true })
    expect((await board()).planning).toBeUndefined()
    expect((await app.request('/api/boards/main/backlog/enable', json({}))).status).toBe(200)
    const after = await board()
    expect(after.backlogOff).toBeUndefined()
    expect(after.planning).toBe('backlog')
    // Twice is refused: it has one now.
    expect((await app.request('/api/boards/main/backlog/enable', json({}))).status).toBe(400)
    // A tracker that cannot turn one on offers nothing.
    const plain = (await (await appWith().request('/api/boards/main/board')).json()) as {
      backlogOff?: boolean
    }
    expect(plain.backlogOff).toBeUndefined()
  })

  it('plans a sprint, starts it, and completes it with the unfinished sent to the backlog', async () => {
    const app = appWith(2)
    const item = (await (
      await app.request('/api/boards/main/items', json({ title: 'Login page', body: '' }))
    ).json()) as WorkUnit
    await app.request('/api/boards/main/items', json({ title: 'Later', body: '', backlog: true }))
    const sprint = (await (
      await app.request('/api/boards/main/sprints', json({ goal: 'Sign-in' }))
    ).json()) as { id: string; name: string }
    expect(sprint.name).toBe('Sprint 1')
    expect(
      (
        await app.request(
          '/api/boards/main/sprints/move',
          json({ refs: [item.ref], sprint: sprint.id }),
        )
      ).status,
    ).toBe(200)
    // Not under way yet, but up next: the board shows it (D234).
    const before = (await (await app.request('/api/boards/main/board')).json()) as {
      sprints: unknown[]
      upcoming?: { id: string }
    }
    expect(before).toMatchObject({ sprints: [], upcoming: { id: sprint.id } })
    expect(await titles(app)).toEqual(['Login page'])
    const days = await app.request('/api/boards/main/sprints/days?from=2026-12-28')
    expect(await days.json()).toEqual({ start: '2026-12-28', end: '2027-01-08' })
    expect((await app.request('/api/boards/main/sprints/days')).status).toBe(400)
    await app.request(
      `/api/boards/main/sprints/${sprint.id}/start`,
      json({ startDate: '2026-12-24T00:00:00Z', endDate: '2027-01-07T00:00:00Z' }),
    )
    const board = (await (await app.request('/api/boards/main/board')).json()) as {
      sprints: { id: string; goal: string }[]
    }
    expect(board.sprints).toMatchObject([{ id: sprint.id, goal: 'Sign-in' }])
    expect(await titles(app)).toEqual(['Login page'])

    const done = await app.request(
      `/api/boards/main/sprints/${sprint.id}/complete`,
      json({ to: 'backlog' }),
    )
    expect(await done.json()).toEqual({ moved: [item.ref], stopped: [] })
    const plan = (await (await app.request('/api/boards/main/sprints')).json()) as {
      sprints: unknown[]
      groups: { sprint?: string; items: { title: string }[] }[]
    }
    expect(plan).toMatchObject({ sprints: [], weeks: 2 })
    // Looking back: the sprint closed, holding nothing it finished, Login page having gone on.
    const looked = (await (await app.request('/api/boards/main/completed')).json()) as {
      sprints: { id: string; name: string }[]
    }
    expect(looked.sprints.map((s) => s.name)).toEqual(['Sprint 1'])
    expect(await (await app.request(`/api/boards/main/completed/${sprint.id}`)).json()).toEqual([])
    expect((await app.request('/api/boards/main/completed/99')).status).toBe(404)
    expect(plan.groups.map((g) => g.items.map((i) => i.title))).toEqual([['Login page', 'Later']])
  })

  it('archives an item off the board and restores it (D203)', async () => {
    const app = appWith()
    const item = (await (
      await app.request('/api/boards/main/items', json({ title: 'Old news', body: '' }))
    ).json()) as WorkUnit
    expect(
      await (await app.request('/api/boards/main/archived', json({ refs: [item.ref] }))).json(),
    ).toEqual({ stopped: [] })
    expect(await titles(app)).toEqual([])
    const archived = (await (await app.request('/api/boards/main/archived')).json()) as {
      item: { title: string }
    }[]
    expect(archived.map((a) => a.item.title)).toEqual(['Old news'])
    await app.request('/api/boards/main/archived/restore', json({ refs: [item.ref] }))
    expect(await titles(app)).toEqual(['Old news'])
    expect((await app.request('/api/boards/main/archived', json({ refs: 'x' }))).status).toBe(400)
  })

  it('a board without sprints has none to plan, and a bad request is a 400', async () => {
    const plain = appWith()
    expect((await plain.request('/api/boards/main/sprints')).status).toBe(400)
    expect(
      (await plain.request('/api/boards/main/items', json({ title: 'x', body: '', backlog: true })))
        .status,
    ).toBe(400)
    const app = appWith(2)
    expect((await app.request('/api/boards/main/sprints', json({ name: 3 }))).status).toBe(400)
    expect(
      (await app.request('/api/boards/main/sprints/1/complete', json({ to: 'later' }))).status,
    ).toBe(400)
    expect((await app.request('/api/boards/main/sprints/move', json({ refs: 'M-1' }))).status).toBe(
      400,
    )
  })
})

describe("epics of souzu's own (D207)", () => {
  it('makes an epic, puts an item under it, and the card carries it', async () => {
    const app = appWith()
    const send = (method: string, path: string, body: unknown) =>
      app.request(`/api/boards/main${path}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
    expect(await (await app.request('/api/boards/main/epics')).json()).toEqual({
      epics: [],
      tags: ['MVP', 'MMP'],
      categories: [],
      makes: true,
    })
    const made = await send('POST', '/epics', { title: 'Billing' })
    expect(made.status).toBe(201)
    expect(await made.json()).toEqual({ ref: 'EPIC-1', title: 'Billing' })
    const item = (await (
      await send('POST', '/items', { title: 'Invoice', body: '' })
    ).json()) as WorkUnit
    const under = (await (
      await send('PUT', `/items/${item.ref}/epic`, { epic: 'EPIC-1' })
    ).json()) as WorkUnit
    expect(under.epic).toEqual({ ref: 'EPIC-1', title: 'Billing' })

    expect(await (await send('PATCH', '/epics/EPIC-1', { title: 'Payments' })).json()).toEqual({
      ref: 'EPIC-1',
      title: 'Payments',
    })
    const board = (await (await app.request('/api/boards/main/board')).json()) as {
      columns: { items: WorkUnit[] }[]
    }
    expect(board.columns.flatMap((c) => c.items.map((i) => i.epic?.title))).toEqual(['Payments'])

    expect((await send('PATCH', '/epics/EPIC-1', { title: 3 })).status).toBe(400)
    expect((await send('DELETE', '/epics/EPIC-1', {})).status).toBe(200)
    expect((await send('DELETE', '/epics/EPIC-1', {})).status).toBe(404)
    expect((await app.request(`/api/boards/main/items/${item.ref}`)).ok).toBe(true)
    const after = (await (await app.request(`/api/boards/main/items/${item.ref}`)).json()) as {
      item: WorkUnit
    }
    expect(after.item.epic).toBeUndefined()
  })
})

describe('the roadmap (D208)', () => {
  it('reads back the categories, placements and phases written through the API', async () => {
    const app = appWith()
    const send = async (method: string, path: string, body: unknown) =>
      app.request(`/api/boards/main${path}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
    await send('POST', '/epics', { title: 'SMS' })
    const category = (await (
      await send('POST', '/roadmap/categories', { name: 'Journey' })
    ).json()) as {
      id: string
    }
    expect(
      (await send('PATCH', '/roadmap/epics/EPIC-1', { tag: 'MVP', category: category.id })).status,
    ).toBe(200)
    const made = await send('POST', '/roadmap/phases', {
      epic: 'EPIC-1',
      type: 'dev',
      start: '2026-12-21',
      end: '2027-01-08',
    })
    expect(made.status).toBe(201)
    const phase = (await made.json()) as { id: string }
    expect((await send('PATCH', `/roadmap/phases/${phase.id}`, { end: '2027-01-15' })).status).toBe(
      200,
    )
    const map = (await (await app.request('/api/boards/main/roadmap')).json()) as {
      edits: boolean
      makesEpics: boolean
      epics: { ref: string; tag?: string; category?: string; phases: { end: string }[] }[]
    }
    expect(map.edits).toBe(true)
    expect(map.makesEpics).toBe(true)
    const item = (await (await send('POST', '/items', { title: 'Texts', body: '' })).json()) as {
      ref: string
    }
    await send('PUT', `/items/${item.ref}/epic`, { epic: 'EPIC-1' })
    const under = (await (
      await app.request('/api/boards/main/roadmap/epics/EPIC-1/items')
    ).json()) as { title: string }[]
    expect(under.map((i) => i.title)).toEqual(['Texts'])
    expect(map.epics).toMatchObject([
      { ref: 'EPIC-1', tag: 'MVP', category: category.id, phases: [{ end: '2027-01-15' }] },
    ])
    expect(
      (await send('POST', '/roadmap/phases', { epic: 'EPIC-1', type: 'dev', start: 'soon' }))
        .status,
    ).toBe(400)
    const settings = (await (await app.request('/api/boards/main/roadmap')).json()) as {
      version: number
      settings: { tags: string[] }
    }
    const saved = await send('PUT', '/roadmap/settings', {
      version: settings.version,
      settings: { ...settings.settings, tags: ['MVP', 'MMP', 'MLP'] },
    })
    expect(await saved.json()).toEqual({ version: settings.version + 1 })
    // Deleting the epic takes it off the roadmap, phases and all.
    await send('DELETE', '/epics/EPIC-1', {})
    await send('POST', '/epics', { title: 'Again' })
    const after = (await (await app.request('/api/boards/main/roadmap')).json()) as {
      epics: { phases: unknown[]; tag?: string }[]
    }
    expect(after.epics).toEqual([{ ref: 'EPIC-1', title: 'Again', phases: [] }])
  })
})

describe('moving an item', () => {
  const post = (
    app: ReturnType<typeof createApp>,
    path: string,
    body: unknown,
  ): Promise<Response> | Response =>
    app.request(path, { method: 'POST', body: JSON.stringify(body) })
  const created = async (app: ReturnType<typeof createApp>): Promise<WorkUnit> =>
    (await (
      await post(app, '/api/boards/main/items', { title: 'Login page', body: '' })
    ).json()) as WorkUnit

  it('moves the item and the board shows it in the new column', async () => {
    const app = appWith()
    const item = await created(app)
    const res = await post(app, `/api/boards/main/items/${item.ref}/transition`, {
      from: 'refining',
      to: 'done',
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ ref: item.ref, status: 'done' })

    const board = (await (await app.request('/api/boards/main/board')).json()) as {
      columns: { status: string; items: WorkUnit[] }[]
    }
    expect(board.columns.map((c) => [c.status, c.items.length])).toEqual([
      ['refining', 0],
      ['ready-to-split', 0],
      ['done', 1],
    ])
  })

  it('a move from a status the item already left is a 409 with where it is now', async () => {
    const app = appWith()
    const item = await created(app)
    await post(app, `/api/boards/main/items/${item.ref}/transition`, {
      from: 'refining',
      to: 'done',
    })

    const res = await post(app, `/api/boards/main/items/${item.ref}/transition`, {
      from: 'refining',
      to: 'ready-to-split',
    })
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({
      error: `${item.ref} is in done, not refining`,
      item: { ref: item.ref, status: 'done' },
    })
  })

  it('a status that is not a column is a 400', async () => {
    const app = appWith()
    const item = await created(app)
    const res = await post(app, `/api/boards/main/items/${item.ref}/transition`, {
      from: 'refining',
      to: 'blocked',
    })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'status "blocked" is not on the board' })
  })
})

describe('item detail', () => {
  const PNG = Uint8Array.from(
    atob(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
    ),
    (c) => c.charCodeAt(0),
  )
  const json = (body: unknown): RequestInit => ({ body: JSON.stringify(body) })
  const created = async (app: ReturnType<typeof createApp>): Promise<WorkUnit> =>
    (await (
      await app.request('/api/boards/main/items', {
        method: 'POST',
        ...json({ title: 'Login', body: '' }),
      })
    ).json()) as WorkUnit
  const upload = (
    app: ReturnType<typeof createApp>,
    ref: string,
    file: File,
  ): Promise<Response> | Response => {
    const form = new FormData()
    form.append('file', file)
    return app.request(`/api/boards/main/items/${ref}/attachments`, { method: 'POST', body: form })
  }

  it('edits the item, comments on it, and reads it all back', async () => {
    const app = appWith()
    const item = await created(app)

    const edited = await app.request(`/api/boards/main/items/${item.ref}`, {
      method: 'PATCH',
      ...json({ expectedVersion: item.version, body: '**bold**' }),
    })
    expect(edited.status).toBe(200)
    const comment = await app.request(`/api/boards/main/items/${item.ref}/comments`, {
      method: 'POST',
      ...json({ body: 'ok' }),
    })
    expect(comment.status).toBe(201)

    const detail = (await (await app.request(`/api/boards/main/items/${item.ref}`)).json()) as {
      item: WorkUnit
      comments: { author: string; kind: string; body: string }[]
    }
    expect(detail.item).toMatchObject({ title: 'Login', body: '**bold**' })
    expect(detail.comments).toMatchObject([{ author: 'human', kind: 'note', body: 'ok' }])
  })

  it('an edit from a replaced version is a 409 with the item as it is now', async () => {
    const app = appWith()
    const item = await created(app)
    const patch = (body: string): Promise<Response> | Response =>
      app.request(`/api/boards/main/items/${item.ref}`, {
        method: 'PATCH',
        ...json({ expectedVersion: item.version, body }),
      })
    await patch('theirs')
    const res = await patch('mine')
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ item: { body: 'theirs' } })
  })

  it('serves an uploaded image inline, with headers that keep it from running anything', async () => {
    const app = appWith()
    const item = await created(app)
    const res = await upload(app, item.ref, new File([PNG], 'dot.png', { type: 'image/png' }))
    expect(res.status).toBe(201)
    const { id } = (await res.json()) as { id: string }

    const file = await app.request(`/api/boards/main/items/${item.ref}/attachments/${id}`)
    expect(file.status).toBe(200)
    expect(file.headers.get('content-type')).toBe('image/png')
    expect(file.headers.get('content-disposition')).toBe("inline; filename*=UTF-8''dot.png")
    expect(file.headers.get('x-content-type-options')).toBe('nosniff')
    expect(file.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox")
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(PNG)
  })

  it('an SVG or HTML upload is only ever downloaded, never shown', async () => {
    const app = appWith()
    const item = await created(app)
    for (const [name, type] of [
      ['x.svg', 'image/svg+xml'],
      ['x.html', 'text/html'],
    ] as const) {
      const res = await upload(app, item.ref, new File(['<script>1</script>'], name, { type }))
      const { id } = (await res.json()) as { id: string }
      const file = await app.request(`/api/boards/main/items/${item.ref}/attachments/${id}`)
      expect(file.headers.get('content-type')).toBe('application/octet-stream')
      expect(file.headers.get('content-disposition')).toMatch(/^attachment;/)
    }
  })

  it('deletes an attachment once the body no longer shows it', async () => {
    const app = appWith()
    const item = await created(app)
    const res = await upload(app, item.ref, new File([PNG], 'dot.png', { type: 'image/png' }))
    const { id } = (await res.json()) as { id: string }
    const patch = async (body: string, version: string): Promise<WorkUnit> =>
      (await (
        await app.request(`/api/boards/main/items/${item.ref}`, {
          method: 'PATCH',
          ...json({ expectedVersion: version, body }),
        })
      ).json()) as WorkUnit
    const remove = (): Promise<Response> | Response =>
      app.request(`/api/boards/main/items/${item.ref}/attachments/${id}`, { method: 'DELETE' })

    const shown = await patch(`![dot.png](attachment:${id})`, item.version)
    const refused = await remove()
    expect(refused.status).toBe(400)
    expect(await refused.json()).toEqual({
      error: `${item.ref}'s body still shows dot.png; take it out of the body first`,
    })

    await patch('', shown.version)
    expect((await remove()).status).toBe(200)
    expect((await app.request(`/api/boards/main/items/${item.ref}/attachments/${id}`)).status).toBe(
      404,
    )
    expect((await remove()).status).toBe(404)
    const detail = (await (await app.request(`/api/boards/main/items/${item.ref}`)).json()) as {
      attachments: unknown[]
      comments: { kind: string; body: string }[]
    }
    expect(detail.attachments).toEqual([])
    expect(detail.comments).toMatchObject([
      { kind: 'system', body: 'Deleted attachment **dot.png**.' },
    ])
  })

  it('a file over 10 MB is a 413', async () => {
    const app = appWith()
    const item = await created(app)
    const big = new File([new Uint8Array(10 * 1024 * 1024 + 70 * 1024)], 'big.bin')
    expect((await upload(app, item.ref, big)).status).toBe(413)
  })
})

describe('tasks', () => {
  const taskMapping: StatusMapping = {
    item: { 'split-review': 'Split Review', 'in-progress': 'In Progress' },
    task: { 'to-do': 'To Do', manual: 'Manual', done: 'Done' },
  }
  const taskStatuses = createStatusMap(taskMapping)
  const setup = async () => {
    const db = openDatabase(':memory:')
    migrate(db, TRACKER_MIGRATIONS)
    const tracker = createSqliteTracker(
      { clock: { now: () => new Date() }, configDir: '', dataDir: '', statuses: taskStatuses },
      db,
      'M',
    )
    const store = memoryStore()
    const app = createApp({
      clock: { now: () => new Date() },
      boards: oneBoard({
        tracker: tracker,
        store: store,
        flow: liveFlow(taskMapping),
        trackerSettings: PINNED,
      }),
      store,
      instance: createLiveInstance({ pollSeconds: 5 }),
      storeSettings: STORE_PAGE,
      agentSettings: AGENTS,
      approvals: APPROVALS,
      tokens: createRunTokens(),
    })
    const item = await tracker.createItem({ title: 'Item', body: '', status: 'split-review' })
    const task = (title: string, blockedBy: string[] = []) =>
      tracker.createTask(item.ref, {
        title,
        body: '',
        status: 'to-do',
        origin: 'splitter',
        blockedBy,
      })
    const first = await task('Prepare')
    const second = await task('Build', [first.ref])
    return { app, store, item, first, second }
  }
  const send = (method: string, body: unknown): RequestInit => ({
    method,
    body: JSON.stringify(body),
  })

  it('reads a task with what it waits for, comments on it, and takes it over', async () => {
    const { app, second } = await setup()
    await app.request(
      `/api/boards/main/tasks/${second.ref}/comments`,
      send('POST', { body: 'mine now' }),
    )
    const moved = await app.request(
      `/api/boards/main/tasks/${second.ref}/transition`,
      send('POST', { from: 'to-do', to: 'manual' }),
    )
    expect(await moved.json()).toMatchObject({ status: 'manual' })
    expect(await (await app.request(`/api/boards/main/tasks/${second.ref}`)).json()).toMatchObject({
      task: { ref: second.ref, status: 'manual', blockedBy: [expect.any(String)] },
      comments: [
        { author: 'human', kind: 'note', body: 'mine now' },
        { author: 'human', kind: 'system', body: 'Moved **To Do** → **Manual**.' },
      ],
    })
  })

  it('a move off the task diagram is a 400, a stale one a 409', async () => {
    const { app, first } = await setup()
    const off = await app.request(
      `/api/boards/main/tasks/${first.ref}/transition`,
      send('POST', { from: 'to-do', to: 'done' }),
    )
    expect(off.status).toBe(400)
    expect(await off.json()).toEqual({ error: `${first.ref} cannot go from to-do to done` })
    const stale = await app.request(
      `/api/boards/main/tasks/${first.ref}/transition`,
      send('POST', { from: 'manual', to: 'done' }),
    )
    expect(stale.status).toBe(409)
  })

  it('edits and deletes a task, and refuses while an agent works on its item', async () => {
    const { app, store, item, first, second } = await setup()
    const edited = await app.request(
      `/api/boards/main/tasks/${first.ref}`,
      send('PATCH', { expectedVersion: first.version, title: 'Prepare well' }),
    )
    expect(await edited.json()).toMatchObject({ title: 'Prepare well' })
    expect(
      (await app.request(`/api/boards/main/tasks/${second.ref}`, { method: 'DELETE' })).status,
    ).toBe(200)
    expect((await app.request(`/api/boards/main/tasks/${second.ref}`)).status).toBe(404)

    await store.createRun({
      target: item.ref,
      item: item.ref,
      rule: 'execute',
      agent: 'fake',
      attempt: 1,
      from: 'in-progress',
      workspace: '/w',
      leaseSeconds: 60,
    })
    const refused = await app.request(`/api/boards/main/tasks/${first.ref}`, { method: 'DELETE' })
    expect(refused.status).toBe(400)
    expect(await refused.json()).toEqual({
      error: `an agent is working on ${item.ref}; stop it before changing ${first.ref}`,
    })
  })
})

describe("MCP for the user's AI client", () => {
  const connect = async (app = appWith()): Promise<Client> => {
    const client = new Client({ name: 'test', version: '0' })
    await client.connect(
      new StreamableHTTPClientTransport(new URL('http://localhost/mcp'), {
        fetch: (url, init) => Promise.resolve(app.request(String(url), init)),
      }),
    )
    return client
  }
  const text = (result: Awaited<ReturnType<Client['callTool']>>): string =>
    (result.content as { type: string; text: string }[])[0]?.text ?? ''

  it('lists the tools', async () => {
    const { tools } = await (await connect()).listTools()
    expect(tools.map((t) => t.name)).toEqual([
      'list_boards',
      'list_board',
      'create_item',
      'list_sprints',
      'list_completed',
      'archive_items',
      'restore_items',
      'list_archived',
      'get_statistics',
      'enable_backlog',
      'create_sprint',
      'update_sprint',
      'start_sprint',
      'complete_sprint',
      'move_to_sprint',
      'move_item',
      'import_jira',
      'set_due_date',
      'set_estimate',
      'correct_status_times',
      'rank_item',
      'answer_item',
      'hold_item',
      'release_item',
      'stop_run',
      'clear_done',
      'pause_engine',
      'resume_engine',
      'get_item',
      'update_item',
      'list_people',
      'assign_item',
      'list_epics',
      'list_epic_items',
      'set_epic',
      'create_epic',
      'update_epic',
      'list_roadmap',
      'update_roadmap_settings',
      'add_phase',
      'update_phase',
      'delete_phase',
      'create_category',
      'update_category',
      'delete_category',
      'delete_epic',
      'delete_item',
      'get_task',
      'move_task',
      'update_task',
      'create_task',
      'delete_task',
      'add_comment',
      'delete_comment',
      'add_attachment',
      'delete_attachment',
      'get_attachment',
      'get_flow',
      'list_approvals',
      'approve_permission',
      'deny_permission',
      'update_flow',
      'check_flow',
      'get_flow_history',
      'push_statuses',
      'get_general',
      'update_general',
      'get_tracker',
      'update_tracker',
      'get_planning',
      'update_planning',
      'get_store',
      'update_store',
      'get_agents',
      'update_agents',
      'check_agents',
      'update_agent_plugins',
      'list_choices',
      'get_repos',
      'update_repos',
      'fetch_repos',
      'get_assistant',
      'update_assistant',
      'update_boards',
      'list_accounts',
    ])
  })

  it('answers a call an agent waits on, the same way the board does (D57, D107)', async () => {
    const client = await connect()
    const answered = APPROVALS.ask({
      board: 'main',
      runId: 'r1',
      item: 'T-1',
      agent: 'claude',
      tool: 'Bash',
      input: { command: 'git push' },
    })
    const listed = JSON.parse(
      text(await client.callTool({ name: 'list_approvals', arguments: {} })),
    ) as { id: string; tool: string }[]
    expect(listed).toMatchObject([{ item: 'T-1', tool: 'Bash', input: { command: 'git push' } }])
    await client.callTool({ name: 'approve_permission', arguments: { id: listed[0]?.id } })
    expect(await answered).toEqual({ behavior: 'allow', updatedInput: { command: 'git push' } })
    expect(APPROVALS.pending('main')).toEqual([])
  })

  it('sets the roadmap holidays by chat, and changes the flow (D212, D213)', async () => {
    const client = await connect()
    const saved = JSON.parse(
      text(
        await client.callTool({
          name: 'update_roadmap_settings',
          arguments: {
            holidays: [{ name: 'New Year', start: '2027-01-01', end: '2027-01-01' }],
          },
        }),
      ),
    ) as { holidays: unknown[]; tags: string[] }
    expect(saved.holidays).toEqual([{ name: 'New Year', start: '2027-01-01', end: '2027-01-01' }])
    // What was not given stays.
    expect(saved.tags).toEqual(['MVP', 'MMP'])
    const bad = await client.callTool({
      name: 'update_roadmap_settings',
      arguments: { holidays: [{ name: 'x', start: '2027-01-02', end: '2027-01-01' }] },
    })
    expect(bad.isError).toBe(true)

    const read = JSON.parse(text(await client.callTool({ name: 'get_flow', arguments: {} }))) as {
      version?: number
    }
    const flow = structuredClone({ ...DEFAULT_FLOW, rules: [] }) as unknown as {
      workflow: { statuses: { name: string; colour?: string }[] }
    }
    flow.workflow.statuses[0]!.name = 'Shaping'
    flow.workflow.statuses[0]!.colour = 'pink'
    const changed = await client.callTool({
      name: 'update_flow',
      arguments: { flow, ...(read.version === undefined ? {} : { version: read.version }) },
    })
    expect(text(changed)).toContain('"version"')
    const after = JSON.parse(text(await client.callTool({ name: 'get_flow', arguments: {} }))) as {
      version: number
      flow: { workflow: { statuses: { name: string; colour?: string }[] } }
    }
    expect(after.version).toBe((read.version ?? 0) + 1)
    expect(after.flow.workflow.statuses[0]?.name).toBe('Shaping')
    // The colour its badge wears (D217).
    expect(after.flow.workflow.statuses[0]?.colour).toBe('pink')
    const unknownColour = structuredClone(flow)
    unknownColour.workflow.statuses[0]!.colour = 'beige'
    const refused = await client.callTool({
      name: 'update_flow',
      arguments: { flow: unknownColour, version: after.version },
    })
    expect(refused.isError).toBe(true)
    expect(text(refused)).toContain('colour must be one of')
    // What the Workflow page shows beside it: the history and the check against the tracker.
    const history = JSON.parse(
      text(await client.callTool({ name: 'get_flow_history', arguments: {} })),
    ) as { versions: { version: number; changes: unknown[] }[] }
    expect(history.versions[0]?.version).toBe(after.version)
    expect(JSON.stringify(history.versions[0]?.changes)).toContain('Shaping')
    const checked = JSON.parse(
      text(await client.callTool({ name: 'check_flow', arguments: {} })),
    ) as { findings: unknown[] }
    expect(Array.isArray(checked.findings)).toBe(true)
    // Saved on a version that is no longer the latest: refused, not written over it.
    const stale = await client.callTool({
      name: 'update_flow',
      arguments: { flow, ...(read.version === undefined ? {} : { version: read.version }) },
    })
    expect(stale.isError).toBe(true)
  })

  it('never takes a secret through a conversation, and keeps the one set (D213)', async () => {
    const saved: unknown[] = []
    const agents = {
      blocked: () => new Set<string>(),
      form: async () => ({
        fields: [{ key: 'env.ANTHROPIC_API_KEY', label: 'API key', type: 'secret' }],
        defaults: {},
      }),
      view: async () => ({ version: 3, agents: [] }),
      save: async (_: unknown, version: unknown, raw: unknown) => {
        saved.push([version, raw])
        return 4
      },
      check: async () => [],
      connections: () => ({}),
    } as unknown as LiveAgents
    const client = await connect(appWith(undefined, agents))
    const update = (key: string) =>
      client.callTool({
        name: 'update_agents',
        arguments: {
          agents: {
            claude: { plugin: '@souzu/claude-cli', options: { env: { ANTHROPIC_API_KEY: key } } },
          },
        },
      })
    const refused = await update('sk-ant-api03-x')
    expect(refused.isError).toBe(true)
    expect(text(refused)).toContain('agent claude: env.ANTHROPIC_API_KEY is a secret')
    expect(saved).toEqual([])
    expect((await update('')).isError).not.toBe(true)
    expect(saved).toEqual([
      [
        undefined,
        { claude: { plugin: '@souzu/claude-cli', options: { env: { ANTHROPIC_API_KEY: '' } } } },
      ],
    ])
  })

  it("lists an epic's items, as the roadmap does when the epic is opened", async () => {
    const client = await connect()
    const call = async (name: string, args: Record<string, unknown>) =>
      JSON.parse(text(await client.callTool({ name, arguments: args }))) as Record<string, unknown>
    const epic = (await call('create_epic', { title: 'Sign-in' }))['ref'] as string
    const item = (await call('create_item', { title: 'Login page' }))['ref'] as string
    await call('create_item', { title: 'Elsewhere' })
    await call('set_epic', { ref: item, epic })
    const listed = JSON.parse(
      text(await client.callTool({ name: 'list_epic_items', arguments: { epic } })),
    ) as { ref: string; title: string }[]
    expect(listed.map((i) => i.title)).toEqual(['Login page'])
  })

  it('an item created through MCP is on the board', async () => {
    const client = await connect()
    const created = await client.callTool({
      name: 'create_item',
      arguments: { title: 'From Claude', body: 'two\nlines' },
    })
    expect(JSON.parse(text(created))).toMatchObject({ title: 'From Claude', status: 'refining' })

    const board = JSON.parse(
      text(await client.callTool({ name: 'list_board', arguments: {} })),
    ) as {
      columns: { status: string; items: { title: string }[] }[]
    }
    expect(board.columns[0]).toMatchObject({
      status: 'refining',
      items: [{ title: 'From Claude' }],
    })
  })

  it('narrows the board to the people picked, as the board page does (D57, D144)', async () => {
    const client = await connect()
    await client.callTool({ name: 'create_item', arguments: { title: 'Nobody’s', body: '' } })
    const titles = async (args: Record<string, unknown>) =>
      (
        JSON.parse(text(await client.callTool({ name: 'list_board', arguments: args }))) as {
          columns: { items: { title: string }[] }[]
        }
      ).columns.flatMap((c) => c.items.map((i) => i.title))
    expect(await titles({})).toEqual(['Nobody’s'])
    expect(await titles({ unassigned: true })).toEqual(['Nobody’s'])
    expect(await titles({ people: ['amy'] })).toEqual([])
  })

  it('sets the day an item is due and takes it off, and refuses what is no day (D57, D228)', async () => {
    const client = await connect(appWith(undefined, AGENTS, withLocalDueDates))
    const call = (name: string, args: Record<string, unknown>) =>
      client.callTool({ name, arguments: args })
    const { ref } = JSON.parse(text(await call('create_item', { title: 'Ship', body: '' }))) as {
      ref: string
    }
    const due = async () =>
      (JSON.parse(text(await call('get_item', { ref }))) as { item: WorkUnit }).item.dueDate
    await call('set_due_date', { ref, due: '2026-12-31' })
    expect(await due()).toBe('2026-12-31')
    const bad = await call('set_due_date', { ref, due: '2026-02-30' })
    expect(bad.isError).toBe(true)
    expect(text(bad)).toContain('is not a day')
    await call('set_due_date', { ref })
    expect(await due()).toBeUndefined()
  })

  it("writes an item's acceptance criteria by the id of their section (D57, D232)", async () => {
    const app = appWith(undefined, AGENTS, withLocalCriteria)
    const client = await connect(app)
    const call = (name: string, args: Record<string, unknown>) =>
      client.callTool({ name, arguments: args })
    const { ref } = JSON.parse(text(await call('create_item', { title: 'Ship', body: '' }))) as {
      ref: string
    }
    const read = async () =>
      (JSON.parse(text(await call('get_item', { ref }))) as { item: WorkUnit }).item
    const before = await read()
    const id = before.sections?.[0]?.id ?? ''
    await call('update_item', { ref, version: before.version, sections: { [id]: '- on time' } })
    const after = await read()
    expect(after.sections).toEqual([{ id, name: 'Acceptance criteria', body: '- on time' }])
    const bad = await call('update_item', { ref, version: after.version, sections: { nope: 'x' } })
    expect(bad.isError).toBe(true)
    expect(text(bad)).toContain('has no text field nope')
    const patch = (sections: unknown) =>
      app.request(`/api/boards/main/items/${ref}`, {
        method: 'PATCH',
        body: JSON.stringify({ expectedVersion: after.version, sections }),
      })
    expect((await patch(['x'])).status).toBe(400)
    expect((await patch({ [id]: '' })).status).toBe(200)
    expect((await read()).sections?.[0]?.body).toBe('')
  })

  it('puts the acceptance criteria of a Jira export in their own field where there is one (D232)', async () => {
    const client = await connect(appWith(undefined, AGENTS, withLocalCriteria))
    const csv = [
      'Summary,Issue key,Issue Type,Status,Status Category,Description,Custom field (Acceptance Criteria),Custom field (Notes)',
      'Invoice,CDPP-2,Story,To Do,To Do,Send it,* on time,by mail',
    ].join('\n')
    const fields = ['Acceptance Criteria', 'Notes']
    await client.callTool({ name: 'import_jira', arguments: { csv, fields, apply: true } })
    const { item } = JSON.parse(
      text(await client.callTool({ name: 'get_item', arguments: { ref: 'CDPP-2' } })),
    ) as { item: WorkUnit }
    expect(item.body).toBe('Send it\n\n## Notes\n\nby mail')
    expect(item.sections?.[0]?.body).toBe('- on time')
  })

  it('brings a Jira export in after a look at the plan, and leaves alone what is here (D57, D229)', async () => {
    const client = await connect(appWith(undefined, AGENTS, withLocalDueDates))
    const call = async <T>(name: string, args: Record<string, unknown>): Promise<T> =>
      JSON.parse(text(await client.callTool({ name, arguments: args }))) as T
    const csv = [
      'Summary,Issue key,Issue Type,Status,Status Category,Due date,Labels,Labels,Description,Custom field (Acceptance Criteria),Custom field (Rank),Comment,Assignee,Parent key',
      'Billing,CDPP-1,Epic,To Do,To Do,,,,,,,,,',
      'Invoice,CDPP-2,Story,Shipped,Done,31/Dec/26 12:00 AM,MVP,web,Send *it*,* on time,0|i,28/Dec/26 4:55 PM;u1;Looks good,Zoe,CDPP-1',
      'Draft,CDPP-3,Sub-task,To Do,To Do,,,,,,,,,CDPP-2',
      'Lost,CDPP-4,Sub-task,To Do,To Do,,,,,,,,,CDPP-9',
    ].join('\n')
    const plan = await call<Record<string, unknown>>('import_jira', { csv })
    expect(plan).toEqual({
      types: [
        { name: 'Epic', count: 1, as: 'epic' },
        { name: 'Story', count: 1, as: 'item' },
        { name: 'Sub-task', count: 2, as: 'task' },
      ],
      statuses: [
        { name: 'Shipped', count: 1, to: 'done' },
        { name: 'To Do', count: 2, to: 'refining' },
      ],
      fields: [{ name: 'Acceptance Criteria', count: 1, picked: true }],
      existing: [],
      unread: 0,
    })
    const first = await call<Record<string, unknown>>('import_jira', { csv, apply: true })
    expect(first).toMatchObject({
      epics: 1,
      items: ['CDPP-2'],
      tasks: ['CDPP-3'],
      failed: [{ ref: 'CDPP-4' }],
      unknown: ['Zoe'],
    })
    const read = await call<{
      item: WorkUnit
      comments: { body: string }[]
      tasks: { ref: string }[]
    }>('get_item', { ref: 'CDPP-2' })
    expect(read.item).toMatchObject({
      status: 'done',
      dueDate: '2026-12-31',
      labels: ['MVP', 'web'],
      body: 'Send **it**\n\n## Acceptance Criteria\n\n- on time',
      epic: { title: 'Billing' },
    })
    expect(read.comments.map((c) => c.body)).toEqual(['*From Jira: 2026-12-28*\n\nLooks good'])
    expect(read.tasks.map((t) => t.ref)).toEqual(['CDPP-3'])

    const again = await call<Record<string, unknown>>('import_jira', { csv, apply: true })
    expect(again).toMatchObject({ epics: 0, items: [], tasks: [], existing: ['CDPP-2', 'CDPP-3'] })
    // Its own numbers go on as before.
    expect((await call<WorkUnit>('create_item', { title: 'New', body: '' })).ref).toMatch(/^M-/)
    const bad = await client.callTool({
      name: 'import_jira',
      arguments: { csv, statuses: { Shipped: 'gone' }, apply: true },
    })
    expect(text(bad)).toContain('status "gone" is not on the board')
    const none = await client.callTool({ name: 'import_jira', arguments: { csv: 'a,b\n1,2' } })
    expect(text(none)).toContain('no column Issue key')
  })

  it('corrects when an item entered a status, and says which times it refuses (D57, D223)', async () => {
    const clock = { now: () => new Date() }
    const client = await connect(
      appWith(undefined, AGENTS, (t, store) => withStatusHistory(t, store, clock)),
    )
    const call = async (name: string, args: Record<string, unknown>) =>
      client.callTool({ name, arguments: args })
    const read = async <T>(name: string, args: Record<string, unknown>): Promise<T> =>
      JSON.parse(text(await call(name, args))) as T
    type History = { status: string; at: string }[]
    const { ref } = await read<{ ref: string }>('create_item', { title: 'Late', body: '' })
    const history = async (): Promise<History> =>
      (await read<{ statusHistory: History }>('get_item', { ref })).statusHistory
    const [entry] = await history()
    const edit = { status: entry?.status, was: entry?.at }
    await call('correct_status_times', {
      ref,
      edits: [{ ...edit, at: '2026-01-05T09:00:00+08:00' }],
    })
    const corrected = [{ status: entry?.status, at: '2026-01-05T01:00:00.000Z' }]
    expect(await history()).toEqual(corrected)
    // The entry as it was is gone, so the same call again is refused.
    const again = await call('correct_status_times', {
      ref,
      edits: [{ ...edit, at: '2026-01-06T09:00:00+08:00' }],
    })
    expect(again.isError).toBe(true)
    expect(text(again)).toContain('read it again')
    expect(await history()).toEqual(corrected)
  })

  it('counts what is under way, what is stuck and what got done (D57, D231)', async () => {
    const clock = { now: () => new Date() }
    const app = appWith(undefined, AGENTS, (t, store) => withStatusHistory(t, store, clock))
    const client = await connect(app)
    const call = async <T>(name: string, args: Record<string, unknown> = {}): Promise<T> =>
      JSON.parse(text(await client.callTool({ name, arguments: args }))) as T
    const tenDaysAgo = new Date(Date.now() - 10 * 86_400_000).toISOString()
    const start = async (title: string): Promise<string> => {
      const { ref } = await call<{ ref: string }>('create_item', { title, body: '' })
      await call('move_item', { ref, from: 'refining', to: 'ready-to-split' })
      const { statusHistory } = await call<{ statusHistory: StatusChange[] }>('get_item', { ref })
      await call('correct_status_times', {
        ref,
        edits: statusHistory.map((h) => ({ status: h.status, was: h.at, at: tenDaysAgo })),
      })
      return ref
    }
    const stuck = await start('Stuck')
    const finished = await start('Finished')
    await call('move_item', { ref: finished, from: 'ready-to-split', to: 'done' })
    const stats = await call<Statistics>('get_statistics')
    expect(stats.sprints).toBeUndefined()
    expect(stats.stuck).toMatchObject([{ ref: stuck, title: 'Stuck', status: 'ready-to-split' }])
    // Ten days hold at least one weekend, and at most two.
    expect(stats.stuck[0]?.days).toBeGreaterThanOrEqual(6)
    expect(stats.stuck[0]?.days).toBeLessThanOrEqual(8)
    expect(stats.weeks.at(-1)?.refs).toEqual([finished])
    expect(stats.stays.map((s) => [s.status, s.stays])).toEqual([['ready-to-split', 1]])
    expect(stats.toDone.items).toBe(1)
    const week = stats.weeks.at(-1)?.week
    const done = await app.request(`/api/boards/main/statistics/done/${week}`)
    expect(((await done.json()) as WorkUnit[]).map((i) => i.title)).toEqual(['Finished'])
    expect((await app.request('/api/boards/main/statistics/done/2020-01-06')).status).toBe(400)
  })

  it('says what became of each sprint, in cards and points (D57, D235, D236)', async () => {
    let now = new Date('2026-12-21T02:00:00.000Z')
    const clock = { now: () => now }
    const app = appWith(undefined, AGENTS, (t, store) =>
      withStatusHistory(
        withLocalSprints(withLocalEstimates(t, store), store, clock, true, () => [
          'refining',
          'ready-to-split',
          'done',
        ]),
        store,
        clock,
      ),
    )
    const client = await connect(app)
    const call = async <T>(name: string, args: Record<string, unknown> = {}): Promise<T> => {
      const res = await client.callTool({ name, arguments: args })
      if (res.isError) throw new Error(text(res))
      return JSON.parse(text(res)) as T
    }
    const make = async (title: string, estimate?: number | string): Promise<string> => {
      const { ref } = await call<WorkUnit>('create_item', { title })
      if (estimate !== undefined) await call('set_estimate', { ref, estimate })
      return ref
    }
    const done = (ref: string) => call('move_item', { ref, from: 'refining', to: 'done' })
    const first = await call<{ id: string }>('create_sprint')
    const shipped = await make('Shipped', 5)
    const late = await make('Late', '3')
    await call('move_to_sprint', { refs: [shipped, late], sprint: first.id })
    await call('start_sprint', { id: first.id })
    now = new Date('2026-12-23T02:00:00.000Z')
    const urgent = await make('Urgent')
    await done(shipped)
    await done(urgent)
    now = new Date('2026-12-25T02:00:00.000Z')
    await call('complete_sprint', { id: first.id, to: 'new' })
    const second = (await call<{ sprints: { id: string }[] }>('list_sprints')).sprints[0]
    now = new Date('2026-12-28T02:00:00.000Z')
    await call('start_sprint', { id: second?.id })
    now = new Date('2026-12-29T02:00:00.000Z')

    const { sprints } = await call<Statistics>('get_statistics')
    expect(sprints).toMatchObject([
      {
        name: 'Sprint 1',
        state: 'closed',
        planned: { items: 2, points: 8 },
        added: { items: 1, points: 0 },
        done: { items: 2, points: 5 },
        unfinished: { items: 1, points: 3 },
        unestimated: 1,
      },
      { state: 'active', planned: { items: 1, points: 3 }, done: { items: 0 } },
    ])
    const before = await call<SprintDetail>('get_statistics', { sprint: first.id })
    expect(before.cards.map((c) => [c.title, c.addedAt])).toEqual([
      ['Shipped', undefined],
      ['Late', undefined],
      ['Urgent', '2026-12-23T02:00:00.000Z'],
    ])
    const detail = await call<SprintDetail>('get_statistics', { sprint: second?.id })
    expect(detail.cards).toEqual([
      {
        ref: late,
        title: 'Late',
        status: 'refining',
        estimate: 3,
        came: 'planned',
        outcome: 'unfinished',
        carried: 1,
      },
    ])
    await expect(call('get_statistics', { sprint: '99' })).rejects.toThrow('no statistics')
    await expect(call('set_estimate', { ref: late, estimate: 'huge' })).rejects.toThrow('1, 2, 3')
    expect(await call<WorkUnit>('set_estimate', { ref: late })).not.toHaveProperty('estimate')
    expect((await call<{ estimates: unknown[] }>('list_board')).estimates).toHaveLength(6)
  })

  it('narrows by words, epic, category and tag, and counts what is done (D57, D220, D221)', async () => {
    const client = await connect()
    const call = async <T>(name: string, args: Record<string, unknown> = {}): Promise<T> =>
      JSON.parse(text(await client.callTool({ name, arguments: args }))) as T
    const billing = await call<{ ref: string }>('create_epic', { title: 'Billing' })
    const items: WorkUnit[] = []
    for (const title of ['Invoice email', 'Refunds', 'Login'])
      items.push(await call<WorkUnit>('create_item', { title }))
    for (const { ref } of items.slice(0, 2)) await call('set_epic', { ref, epic: billing.ref })
    const category = await call<{ id: string }>('create_category', { name: 'Money' })
    await call('update_epic', { ref: billing.ref, tag: 'MVP', category: category.id })
    expect(await call('list_epics')).toEqual([
      { ref: billing.ref, title: 'Billing', tag: 'MVP', category: category.id },
    ])

    const titles = async (args: Record<string, unknown>) =>
      (await call<{ columns: { items: WorkUnit[] }[] }>('list_board', args)).columns.flatMap((c) =>
        c.items.map((i) => i.title),
      )
    expect(await titles({ text: 'EMAIL' })).toEqual(['Invoice email'])
    expect(await titles({ epics: ['none'] })).toEqual(['Login'])
    expect(await titles({ tags: ['MVP'] })).toEqual(['Invoice email', 'Refunds'])
    expect(await titles({ categories: [category.id], text: 'refunds' })).toEqual(['Refunds'])

    await call('move_item', { ref: items[0]?.ref, from: 'refining', to: 'done' })
    const map = await call<{ progress: unknown }>('list_roadmap')
    expect(map.progress).toEqual({ [billing.ref]: { done: 1, total: 2 } })
  })

  it('assigns an item to an account of a local board, and refuses one it lacks (D57, D218)', async () => {
    const accounts = memoryStore()
    const amy = await accounts.createAccount({
      username: 'amy',
      displayName: 'Amy',
      access: 'member',
    })
    const client = await connect(
      appWith(undefined, AGENTS, (t) => withLocalAssignees(t, accounts, () => MAIN_BOARD)),
    )
    const call = async (name: string, args: Record<string, unknown> = {}) =>
      client.callTool({ name, arguments: args })
    const people = JSON.parse(text(await call('list_people'))) as { id: string }[]
    expect(people).toEqual([{ id: amy.userId, name: 'Amy' }])
    const { ref } = JSON.parse(
      text(await call('create_item', { title: 'Hers', body: '' })),
    ) as WorkUnit
    await call('assign_item', { ref, assignee: amy.userId })
    const read = JSON.parse(text(await call('get_item', { ref }))) as { item: WorkUnit }
    expect(read.item).toMatchObject({ assignee: amy.userId, assigneeName: 'Amy' })
    const refused = await call('assign_item', { ref, assignee: 'nobody' })
    expect(refused.isError).toBe(true)
    expect(text(refused)).toContain('nobody is not someone who sees this board')
    await call('assign_item', { ref })
    const after = JSON.parse(text(await call('get_item', { ref }))) as { item: WorkUnit }
    expect(after.item.assignee).toBeUndefined()
  })

  it('clears the done column and brings it back, as the board page does (D57, D150)', async () => {
    const client = await connect()
    const made = JSON.parse(
      text(
        await client.callTool({ name: 'create_item', arguments: { title: 'Finished', body: '' } }),
      ),
    ) as { ref: string }
    await client.callTool({
      name: 'move_item',
      arguments: { ref: made.ref, from: 'refining', to: 'done' },
    })
    const done = async () => {
      const board = JSON.parse(
        text(await client.callTool({ name: 'list_board', arguments: {} })),
      ) as { columns: { status: string; items: { ref: string }[] }[]; cleared: number }
      return {
        items: board.columns.find((c) => c.status === 'done')?.items.map((i) => i.ref),
        cleared: board.cleared,
      }
    }
    expect(JSON.parse(text(await client.callTool({ name: 'clear_done', arguments: {} })))).toEqual({
      cleared: 1,
    })
    expect(await done()).toEqual({ items: [], cleared: 1 })
    await client.callTool({ name: 'clear_done', arguments: { show: true } })
    expect(await done()).toEqual({ items: [made.ref], cleared: 0 })
  })

  it('moves an item, and a stale move says where the item is now', async () => {
    const client = await connect()
    const item = JSON.parse(
      text(await client.callTool({ name: 'create_item', arguments: { title: 'From Claude' } })),
    ) as WorkUnit
    const moved = await client.callTool({
      name: 'move_item',
      arguments: { ref: item.ref, from: 'refining', to: 'ready-to-split' },
    })
    expect(JSON.parse(text(moved))).toMatchObject({ ref: item.ref, status: 'ready-to-split' })

    const stale = await client.callTool({
      name: 'move_item',
      arguments: { ref: item.ref, from: 'refining', to: 'done' },
    })
    expect(stale.isError).toBe(true)
    expect(text(stale)).toContain(`${item.ref} is in ready-to-split, not refining`)
  })

  it('orders the cards in a column, the same through the tool and the board (D115)', async () => {
    // One app for both, so the board's call and the tool's reach the same tracker.
    const app = appWith()
    const client = new Client({ name: 'test', version: '0' })
    await client.connect(
      new StreamableHTTPClientTransport(new URL('http://localhost/mcp'), {
        fetch: (url, init) => Promise.resolve(app.request(String(url), init)),
      }),
    )
    const create = async (title: string) =>
      (
        JSON.parse(
          text(await client.callTool({ name: 'create_item', arguments: { title } })),
        ) as WorkUnit
      ).ref
    const [a, b, c] = [await create('a'), await create('b'), await create('c')]
    const order = async (): Promise<string[]> =>
      (
        JSON.parse(text(await client.callTool({ name: 'list_board', arguments: {} }))) as {
          columns: { items: { ref: string }[] }[]
        }
      ).columns
        .flatMap((col) => col.items.map((i) => i.ref))
        .filter((r) => [a, b, c].includes(r))
    expect(await order()).toEqual([a, b, c])
    await client.callTool({ name: 'rank_item', arguments: { ref: c, before: a } })
    expect(await order()).toEqual([c, a, b])
    const res = await app.request(`/api/boards/main/items/${a}/rank`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ after: b }),
    })
    expect(res.status).toBe(200)
    expect(await order()).toEqual([c, b, a])
    const both = await client.callTool({
      name: 'rank_item',
      arguments: { ref: a, before: b, after: c },
    })
    expect(both.isError).toBe(true)
    expect(text(both)).toContain('give exactly one of before and after')
  })

  it('reads, edits and comments on an item, and hands an image back as an image', async () => {
    const client = await connect()
    const item = JSON.parse(
      text(await client.callTool({ name: 'create_item', arguments: { title: 'From Claude' } })),
    ) as WorkUnit
    await client.callTool({
      name: 'update_item',
      arguments: { ref: item.ref, version: item.version, body: 'new body' },
    })
    await client.callTool({ name: 'add_comment', arguments: { ref: item.ref, body: 'hi' } })
    const attachment = JSON.parse(
      text(
        await client.callTool({
          name: 'add_attachment',
          arguments: {
            ref: item.ref,
            filename: 'dot.png',
            mimeType: 'image/png',
            base64:
              'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
          },
        }),
      ),
    ) as { id: string }

    const detail = JSON.parse(
      text(await client.callTool({ name: 'get_item', arguments: { ref: item.ref } })),
    ) as { item: WorkUnit; comments: { body: string }[]; attachments: { filename: string }[] }
    expect(detail.item.body).toBe('new body')
    expect(detail.comments.map((c) => c.body)).toEqual(['hi'])
    expect(detail.attachments.map((a) => a.filename)).toEqual(['dot.png'])

    const image = await client.callTool({
      name: 'get_attachment',
      arguments: { ref: item.ref, id: attachment.id },
    })
    expect(image.content).toMatchObject([{ type: 'image', mimeType: 'image/png' }])

    await client.callTool({
      name: 'delete_attachment',
      arguments: { ref: item.ref, id: attachment.id },
    })
    const after = JSON.parse(
      text(await client.callTool({ name: 'get_item', arguments: { ref: item.ref } })),
    ) as { attachments: unknown[] }
    expect(after.attachments).toEqual([])
  })
})

describe('the flow settings (D91)', () => {
  // The flow out of the store, with the tracker keyed by it, as the server starts.
  const setup = async () => {
    const store = memoryStore()
    const flow = await loadFlow(store, { agents: ['fake'], defaultMaxAttempts: 3 })
    const db = openDatabase(':memory:')
    migrate(db, TRACKER_MIGRATIONS)
    const tracker = createSqliteTracker(
      { clock: { now: () => new Date() }, configDir: '', dataDir: '', statuses: flow.statuses },
      db,
      'M',
    )
    const app = createApp({
      clock: { now: () => new Date() },
      boards: oneBoard({ tracker: tracker, store: store, flow: flow, trackerSettings: PINNED }),
      store,
      instance: createLiveInstance({ pollSeconds: 5 }),
      storeSettings: STORE_PAGE,
      agentSettings: AGENTS,
      approvals: APPROVALS,
      tokens: createRunTokens(),
    })
    return { app, tracker }
  }
  const put = (app: ReturnType<typeof createApp>, version: number | undefined, flow: unknown) =>
    app.request('/api/boards/main/flow', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...(version === undefined ? {} : { version }), flow }),
    })
  const stations = DEFAULT_FLOW['workflow'] as { statuses: { id: string; name: string }[] }
  const withStations = (statuses: unknown[], entry = 'to-do') => ({
    ...DEFAULT_FLOW,
    workflow: { ...stations, statuses, roles: { entry, failure: 'blocked', done: 'done' } },
  })

  it('starts on the default, never saved, with what the form picks from', async () => {
    const { app } = await setup()
    expect(await (await app.request('/api/boards/main/flow')).json()).toEqual({
      // The default rules run on the first agent (D114).
      flow: defaultFlow('fake'),
      agents: ['fake'],
      defaultMaxAttempts: 3,
      // What a new rule starts from on the page (D109).
      templates: TEMPLATES,
      // sqlite takes any key.
      trackerStatuses: null,
      canPush: false,
    })
  })

  it('a save shows on the board at once, and a save from an older version is a 409', async () => {
    const { app } = await setup()
    const added = withStations([...stations.statuses, { id: 'ai-review', name: 'AI Review' }])
    const saved = await put(app, undefined, added)
    expect(await saved.json()).toEqual({ version: 1 })
    const board = (await (await app.request('/api/boards/main/board')).json()) as {
      columns: { status: string }[]
      unmatched: string[]
    }
    expect(board.columns.map((c) => c.status).at(-1)).toBe('ai-review')
    expect(board.unmatched).toEqual([])
    expect(await (await app.request('/api/boards/main/flow')).json()).toMatchObject({
      version: 1,
      flow: added,
    })

    const stale = await put(app, undefined, DEFAULT_FLOW)
    expect(stale.status).toBe(409)
    expect(await (await app.request('/api/boards/main/flow')).json()).toMatchObject({ version: 1 })
  })

  it('the page asks for what the start prints about the tracker (D142)', async () => {
    const { tracker } = await setup()
    const store = memoryStore()
    const flow = await loadFlow(store, { agents: ['fake'], defaultMaxAttempts: 3 })
    const app = createApp({
      clock: { now: () => new Date() },
      boards: oneBoard({
        tracker: Object.assign(Object.create(tracker) as typeof tracker, {
          doctor: async () => [{ level: 'warning' as const, message: 'no column for to-do' }],
        }),
        store: store,
        flow: flow,
        trackerSettings: {
          ...PINNED,
          current: () => ({ plugin: '@acme/tracker', options: {} }),
        } as LiveTracker,
      }),
      store,
      instance: createLiveInstance({ pollSeconds: 5 }),
      storeSettings: STORE_PAGE,
      agentSettings: AGENTS,
      approvals: APPROVALS,
      tokens: createRunTokens(),
    })
    expect(await (await app.request('/api/boards/main/flow/check')).json()).toEqual({
      findings: [
        { level: 'warning', where: 'tracker @acme/tracker', message: 'no column for to-do' },
      ],
    })
  })

  it('the history lists every save newest first, each against the one before it (W4b)', async () => {
    const { app } = await setup()
    expect(await (await app.request('/api/boards/main/flow/history')).json()).toEqual({
      versions: [],
    })
    const added = withStations([...stations.statuses, { id: 'ai-review', name: 'AI Review' }])
    await put(app, undefined, added)
    await put(app, 1, { ...added, labels: { hold: 'paused' } })
    const { versions } = (await (await app.request('/api/boards/main/flow/history')).json()) as {
      versions: { version: number; flow: unknown; changes: { text: string }[] }[]
    }
    expect(versions.map((v) => [v.version, v.changes.map((c) => c.text)])).toEqual([
      [2, ['Hold label: hold → paused']],
      [1, ['Added the status AI Review (ai-review)']],
    ])
    // Restoring is saving an old one again, through the same checks as any save.
    expect(await (await put(app, 2, versions[1]?.flow)).json()).toEqual({ version: 3 })
    const after = (await (await app.request('/api/boards/main/flow/history')).json()) as {
      versions: typeof versions
    }
    expect(after.versions[0]?.changes.map((c) => c.text)).toEqual(['Hold label: paused → hold'])
  })

  it('refuses a flow that cannot work, saying where', async () => {
    const { app } = await setup()
    const res = await put(app, undefined, {
      ...DEFAULT_FLOW,
      rules: [{ id: 'split', watch: 'ready-to-split', agent: 'claude' }],
    })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({
      error: `rules[0] (split).agent: no agent "claude" on the Agents page`,
    })
  })

  it('a new display name is fine with items on it; a new id is not, and names them', async () => {
    const { app, tracker } = await setup()
    const item = await tracker.createItem({
      title: 'Login page',
      body: '',
      status: 'needs-answers',
    })
    const renamed = (to: { id: string; name: string }) =>
      withStations(stations.statuses.map((s) => (s.id === 'needs-answers' ? { ...s, ...to } : s)))
    expect(
      (await put(app, undefined, renamed({ id: 'needs-answers', name: 'Asked' }))).status,
    ).toBe(200)
    const board = (await (await app.request('/api/boards/main/board')).json()) as {
      columns: { status: string; displayName: string; items: unknown[] }[]
    }
    expect(board.columns.find((c) => c.status === 'needs-answers')).toMatchObject({
      displayName: 'Asked',
      items: [{ ref: item.ref }],
    })

    const moved = await put(app, 1, renamed({ id: 'asked', name: 'Asked' }))
    expect(moved.status).toBe(400)
    expect(await moved.json()).toEqual({
      error: `move these off the statuses removed, rekeyed or no longer first of a shared key, in the backlog and the archive too: ${item.ref} (needs-answers)`,
    })
  })
})

describe('the built board', () => {
  it('serves the page and its assets at / next to the API', async () => {
    const webDir = mkdtempSync(join(tmpdir(), 'souzu-web-'))
    mkdirSync(join(webDir, 'assets'))
    writeFileSync(join(webDir, 'index.html'), '<div id="app"></div>')
    writeFileSync(join(webDir, 'assets', 'app.js'), 'export {}')
    const app = createApp({
      clock: { now: () => new Date() },
      boards: oneBoard({
        tracker: memoryTracker(),
        store: memoryStore(),
        flow: liveFlow(mapping),
        trackerSettings: PINNED,
      }),
      store: memoryStore(),
      instance: createLiveInstance({ pollSeconds: 5 }),
      storeSettings: STORE_PAGE,
      agentSettings: AGENTS,
      approvals: APPROVALS,
      tokens: createRunTokens(),
      webDir,
    })
    const page = await app.request('/')
    expect(page.headers.get('Content-Type')).toContain('text/html')
    expect(await page.text()).toBe('<div id="app"></div>')
    // Asked for again each time, so a new version shows at once; assets are named by content.
    expect(page.headers.get('Cache-Control')).toBe('no-cache')
    const asset = await app.request('/assets/app.js')
    expect(asset.status).toBe(200)
    expect(asset.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable')
    const health = await app.request('/api/health')
    expect(await health.json()).toEqual({ ok: true })
    expect(health.headers.get('Cache-Control')).toBeNull()
  })
})

describe('instance settings (D105)', () => {
  const setup = async () => {
    const store = memoryStore()
    const flow = await loadFlow(store, { agents: ['fake'], defaultMaxAttempts: 3 })
    const instance = createLiveInstance({ pollSeconds: 5 })
    const app = createApp({
      clock: { now: () => new Date() },
      boards: oneBoard({
        tracker: memoryTracker(),
        store: store,
        flow: flow,
        trackerSettings: PINNED,
      }),
      store,
      instance,
      storeSettings: STORE_PAGE,
      agentSettings: AGENTS,
      approvals: APPROVALS,
      tokens: createRunTokens(),
    })
    return { app, flow, instance }
  }
  const put = (app: ReturnType<typeof createApp>, version: number | undefined, value: unknown) =>
    app.request('/api/instance', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...(version === undefined ? {} : { version }), instance: value }),
    })

  it('starts on the defaults, never saved', async () => {
    const { app } = await setup()
    expect(await (await app.request('/api/instance')).json()).toEqual({
      instance: {
        poll: { intervalSeconds: 5 },
        limits: {
          maxConcurrentRuns: 2,
          leaseSeconds: 120,
          defaultMaxAttempts: 3,
          softGraceSeconds: 300,
          hardGraceSeconds: 10,
        },
      },
    })
  })

  it('a save applies at once, and a save from an older version is a 409', async () => {
    const { app, instance } = await setup()
    expect(await (await put(app, undefined, { poll: { intervalSeconds: 2 } })).json()).toEqual({
      version: 1,
    })
    expect(instance.current().pollSeconds).toBe(2)
    expect(await (await app.request('/api/instance')).json()).toMatchObject({
      version: 1,
      instance: { poll: { intervalSeconds: 2 } },
    })
    expect((await put(app, undefined, {})).status).toBe(409)
    expect(instance.current().pollSeconds).toBe(2)
  })

  it('refuses settings that cannot work, saying where, and keeps the ones in use', async () => {
    const { app, instance } = await setup()
    const res = await put(app, undefined, { limits: { leaseSeconds: 0 } })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({
      error: 'limits.leaseSeconds must be a whole number of at least 1',
    })
    expect(instance.current().limits.leaseSeconds).toBe(120)
  })

  it('a rule that sets no attempts follows the default as it changes', async () => {
    const { app, flow } = await setup()
    const rule = {
      id: 'split',
      watch: 'ready-to-split',
      agent: 'fake',
      outcomes: { succeeded: 'split-review' },
    }
    const saved = await app.request('/api/boards/main/flow', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ flow: { ...DEFAULT_FLOW, rules: [rule] } }),
    })
    expect(saved.status).toBe(200)
    expect(flow.current().rules[0]?.maxAttempts).toBe(3)
    await put(app, undefined, { limits: { defaultMaxAttempts: 5 } })
    expect(flow.current().rules[0]?.maxAttempts).toBe(5)
    expect(flow.context.defaultMaxAttempts).toBe(5)
  })
})

describe('the settings export (D167)', () => {
  const io = {
    exportParts: async () => [{ pick: 'agents', label: 'Agents: claude' }],
    export: async (picks?: readonly string[]) => ({ souzu: 'settings', picks }),
    preview: async () => ({ fresh: true, parts: [], missing: [], secrets: [] }),
    apply: async (
      _actor: unknown,
      _raw: unknown,
      picks: readonly string[],
      _given: unknown,
      into: Record<string, string>,
    ) => ({ written: [...picks], into }),
  } as unknown as SettingsIO
  const app = () =>
    createApp({
      clock: { now: () => new Date() },
      boards: oneBoard({
        tracker: memoryTracker(),
        store: memoryStore(),
        flow: liveFlow(mapping),
        trackerSettings: PINNED,
      }),
      store: memoryStore(),
      instance: createLiveInstance({ pollSeconds: 5 }),
      storeSettings: STORE_PAGE,
      agentSettings: AGENTS,
      settingsIO: io,
      approvals: APPROVALS,
      tokens: createRunTokens(),
    })
  const post = (a: ReturnType<typeof createApp>, body: unknown) =>
    a.request('/api/settings/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })

  it('lists the parts to export, and downloads the ones picked as a file', async () => {
    const a = app()
    expect(await (await a.request('/api/settings/export/parts')).json()).toEqual({
      parts: [{ pick: 'agents', label: 'Agents: claude' }],
    })
    const res = await a.request('/api/settings/export?pick=agents&pick=flow%40main')
    expect(res.headers.get('Content-Disposition')).toBe(
      'attachment; filename="souzu-settings.json"',
    )
    expect(await res.json()).toEqual({ souzu: 'settings', picks: ['agents', 'flow@main'] })
    expect(await (await a.request('/api/settings/export')).json()).toEqual({ souzu: 'settings' })
  })

  it('imports the parts picked, and refuses picks or secrets of the wrong shape', async () => {
    const a = app()
    expect(await (await post(a, { file: {}, picks: ['agents'], secrets: {} })).json()).toEqual({
      written: ['agents'],
      into: {},
    })
    expect(
      await (await post(a, { file: {}, picks: ['flow@ops'], into: { ops: 'main' } })).json(),
    ).toEqual({ written: ['flow@ops'], into: { ops: 'main' } })
    expect((await post(a, { file: {}, picks: [], into: { ops: 1 } })).status).toBe(400)
    expect((await post(a, { file: {}, picks: 'agents' })).status).toBe(400)
    expect((await post(a, { file: {}, picks: [], secrets: { x: 1 } })).status).toBe(400)
  })
})
