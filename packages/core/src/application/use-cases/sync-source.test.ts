import { describe, expect, it } from 'vite-plus/test'
import type { Run } from '../../domain/run'
import type { SourceLink } from '../../domain/source-link'
import type { WorkUnit } from '../../domain/work-unit'
import type { Roles } from '../../domain/workflow'
import { storeStub } from '../../testing/store-stub'
import { unfailing } from '../../testing/unfailing'
import { trackerStub } from '../../testing/tracker-stub'
import type { SourceIssue, SourcePort } from '../ports/source'
import type { KeptEpic } from '../ports/store'
import type { Failed } from '../apart'
import { EditConflict } from '../edit-conflict'
import { withLocalDueDates } from '../local-due-dates'
import { withSourcedItems } from '../sourced-items'
import { StatusConflict } from '../status-conflict'
import { syncSource } from './sync-source'

const roles: Roles = { entry: 'to-do', failure: 'blocked', done: 'done' }
const stations = ['to-do', 'in-progress', 'done']
const URL = 'https://github.com/o/r/issues/'

const issue = (n: number, closed = false, assignees: string[] = []): SourceIssue => ({
  key: `${URL}${n}`,
  name: `#${n}`,
  url: `${URL}${n}`,
  title: `Issue ${n}`,
  body: `Body ${n}`,
  closed,
  assignees,
})

const run = (over: Partial<Run>): Run => ({
  id: 'r',
  target: 'TSK-1',
  item: 'TSK-1',
  rule: 'execute',
  agent: 'claude',
  attempt: 1,
  workspace: '',
  state: 'finished',
  produced: { questions: 0, tasks: 0 },
  leaseUntil: '',
  startedAt: '2026-12-05T01:00:00Z',
  lastActivityAt: '',
  ...over,
})

// The board, the store's links and the issues over there, each kept as a test sees them.
function world(setup: {
  items?: [string, string][]
  links?: SourceLink[]
  issues?: SourceIssue[]
  runs?: Run[]
  conflict?: boolean
  // Issues nest over there, as GitHub's sub-issues (D207).
  nesting?: boolean
  epics?: KeptEpic[]
  under?: [string, string][]
}) {
  const items = new Map<string, WorkUnit>(
    (setup.items ?? []).map(([ref, status]) => [
      ref,
      { ref, kind: 'item', title: ref, body: '', status, labels: [], version: '1' },
    ]),
  )
  const links = new Map((setup.links ?? []).map((l) => [l.issue, l]))
  const issues = new Map((setup.issues ?? []).map((i) => [i.key, i]))
  const log: string[] = []
  // Who each line is from: the engine, since no person did any of it.
  const authors: string[] = []
  const said: string[] = []
  let next = items.size + 1
  const tracker = trackerStub({
    createItem: async (n) => {
      const ref = `TSK-${next++}`
      const unit: WorkUnit = { ref, kind: 'item', ...n, labels: [], version: '1' }
      items.set(ref, unit)
      return unit
    },
    list: async (_, wanted) => [...items.values()].filter((i) => wanted.includes(i.status)),
    get: async (ref) => ({ ...(items.get(ref) as WorkUnit) }),
    updateItem: async (ref, version, patch) => {
      const unit = items.get(ref) as WorkUnit
      if (unit.version !== version) throw new EditConflict(unit)
      if (patch.title !== undefined) unit.title = patch.title
      unit.version = `${Number(version) + 1}`
      return { ...unit }
    },
    transition: async (ref, from, to) => {
      const unit = items.get(ref)
      if (unit === undefined) throw new Error('no such item')
      if (setup.conflict === true || unit.status !== from) throw new StatusConflict(from, unit)
      unit.status = to
      return unit
    },
    addComment: async (c) => {
      log.push(`${c.target}: ${c.body}`)
      authors.push(`${c.author} ${c.kind}`)
      return {
        id: 'c',
        target: c.target,
        author: c.author,
        kind: c.kind,
        body: c.body,
        createdAt: '',
      }
    },
  })
  const epics: KeptEpic[] = [...(setup.epics ?? [])]
  const under = new Map<string, string>(setup.under ?? [])
  const due = new Map<string, string>()
  const own = new Map<string, string>()
  const kept = (of: Map<string, string>) => async (refs: readonly string[]) =>
    Object.fromEntries(refs.flatMap((r) => (of.has(r) ? [[r, of.get(r) ?? '']] : [])))
  const store = storeStub({
    itemDueDates: kept(due),
    setItemDueDate: async (ref, day) =>
      void (day === undefined ? due.delete(ref) : due.set(ref, day)),
    itemAssignees: kept(own),
    setItemAssignee: async (ref, who) =>
      void (who === undefined ? own.delete(ref) : own.set(ref, who)),
    sourceLinks: async () => [...links.values()],
    saveSourceLink: async (l) => void links.set(l.issue, l),
    runsFor: async (ref) => (setup.runs ?? []).filter((r) => r.item === ref),
    epics: async () => epics.map((e) => ({ ...e })),
    saveEpic: async (e) => {
      const at = epics.findIndex((x) => x.ref === e.ref)
      if (at === -1) epics.push(e)
      else epics[at] = e
    },
    itemEpics: async (refs) =>
      Object.fromEntries(refs.flatMap((r) => (under.has(r) ? [[r, under.get(r) ?? '']] : []))),
    setItemEpic: async (refs, epic) => {
      for (const r of refs)
        if (epic === undefined) under.delete(r)
        else under.set(r, epic)
    },
  })
  const source: SourcePort = {
    list: async () => [...issues.values()].filter((i) => !i.closed && !i.title.includes('theirs')),
    get: async (key) => {
      const found = issues.get(key)
      return found === undefined ? undefined : { issue: found, comments: [] }
    },
    comment: async (key, body) => void said.push(`${key}: ${body}`),
    close: async (key) => {
      said.push(`${key}: closed`)
      const found = issues.get(key)
      if (found !== undefined) found.closed = true
    },
    reopen: async (key) => {
      said.push(`${key}: reopened`)
      const found = issues.get(key)
      if (found !== undefined) found.closed = false
    },
    ...(setup.nesting === true ? { setParent: async () => {} } : {}),
  }
  const sync = (failed: Failed = unfailing) =>
    syncSource({ tracker, store, source, named: (s) => s.toUpperCase(), failed }, roles, stations)
  return {
    due,
    items,
    links,
    log,
    authors,
    said,
    sync,
    tracker,
    store,
    source,
    issues,
    epics,
    under,
  }
}

const link = (n: number, ref: string, closed = false, more: Partial<SourceLink> = {}) => ({
  issue: `${URL}${n}`,
  ref,
  closed,
  assignees: [],
  ...more,
})

describe('syncSource (D154)', () => {
  it('keeps who an issue is assigned to on its link, as it changes over there (D158)', async () => {
    const w = world({ issues: [issue(12, false, ['eli', 'amy'])] })
    await w.sync()
    expect(w.links.get(`${URL}12`)?.assignees).toEqual(['eli', 'amy'])
    w.issues.set(`${URL}12`, issue(12, false, ['amy']))
    await w.sync()
    expect(w.links.get(`${URL}12`)?.assignees).toEqual(['amy'])
    expect(w.items.size).toBe(1)
  })

  it('does not give a card back to who had it when the list lags its new assignee', async () => {
    const w = world({
      items: [['TSK-1', 'to-do']],
      links: [link(12, 'TSK-1', false, { assignees: ['bo'] })],
      issues: [issue(12, false, ['bo'])],
    })
    w.source.list = async () => [issue(12, false, ['eli'])]
    await w.sync()
    expect(w.links.get(`${URL}12`)?.assignees).toEqual(['bo'])
  })

  it('keeps what a person chose while a new assignee is being read', async () => {
    const w = world({
      items: [['TSK-1', 'to-do']],
      links: [link(12, 'TSK-1')],
      issues: [issue(12, false, ['amy'])],
    })
    const { get } = w.source
    w.source.get = async (key) => {
      w.links.set(key, link(12, 'TSK-1', false, { closing: 'Fixed by hand.' }))
      return get(key)
    }
    await w.sync()
    expect(w.links.get(`${URL}12`)).toEqual(
      link(12, 'TSK-1', false, { assignees: ['amy'], closing: 'Fixed by hand.' }),
    )
  })

  it('brings an open issue in at the entry station, once', async () => {
    const w = world({ issues: [issue(12)] })
    await w.sync()
    await w.sync()
    expect([...w.items.values()]).toMatchObject([
      { ref: 'TSK-1', title: 'Issue 12', body: '', status: 'to-do' },
    ])
    expect(w.links.get(`${URL}12`)).toEqual(link(12, 'TSK-1'))
    expect(w.log).toEqual(['TSK-1: Brought in from #12.'])
    expect(w.authors).toEqual(['engine system'])
    expect(w.said).toEqual([])
  })

  it('knows an issue whose address its source writes another way since', async () => {
    const w = world({
      items: [['TSK-1', 'to-do']],
      links: [link(12, 'TSK-1')],
      issues: [issue(12)],
    })
    w.source.list = async () => [
      { ...issue(12), key: 'https://github.com/o/r/work_items/12', formerKeys: [`${URL}12`] },
    ]
    await w.sync()
    expect([...w.items.keys()]).toEqual(['TSK-1'])
    expect([...w.links.keys()]).toEqual([`${URL}12`])
    expect(w.items.get('TSK-1')?.status).toBe('to-do')
  })

  it('takes the card back when its link is not saved, so the next round brings it in once', async () => {
    const w = world({ issues: [issue(12)] })
    const save = w.store.saveSourceLink.bind(w.store)
    let down = true
    w.store.saveSourceLink = async (l) => {
      if (down) throw new Error('the store is down')
      return save(l)
    }
    w.tracker.deleteItem = async (ref) => void w.items.delete(ref)
    await expect(w.sync()).rejects.toThrow('the store is down')
    expect(w.items.size).toBe(0)
    down = false
    await w.sync()
    expect([...w.items.values()].map((i) => i.title)).toEqual(['Issue 12'])
  })

  it('closes the issue with what a person chose to leave, and forgets it after (D158)', async () => {
    const w = world({
      items: [['TSK-1', 'done']],
      links: [link(12, 'TSK-1', false, { closing: 'Fixed in v2.\n\nThanks!' })],
      issues: [issue(12)],
      runs: [run({ outcome: 'succeeded', summary: 'Built it.' })],
    })
    await w.sync()
    expect(w.said).toEqual([`${URL}12: Fixed in v2.\n\nThanks!`, `${URL}12: closed`])
    expect(w.links.get(`${URL}12`)).toEqual(link(12, 'TSK-1', true))
    await w.sync()
    expect(w.said).toHaveLength(2)
  })

  it('says what a person chose once, however often the close is refused (D242)', async () => {
    const w = world({
      items: [['TSK-1', 'done']],
      links: [link(12, 'TSK-1', false, { closing: 'Fixed in v2.' })],
      issues: [issue(12)],
    })
    const close = w.source.close
    let refused = true
    w.source.close = async (key) => {
      if (refused) throw new Error('403')
      return close(key)
    }
    const failed: string[] = []
    await w.sync((ref) => failed.push(ref))
    await w.sync((ref) => failed.push(ref))
    expect(failed).toEqual(['TSK-1', 'TSK-1'])
    refused = false
    await w.sync()
    expect(w.said).toEqual([`${URL}12: Fixed in v2.`, `${URL}12: closed`])
    expect(w.links.get(`${URL}12`)).toEqual(link(12, 'TSK-1', true))
  })

  it('goes on with the other issues when one is refused (D242)', async () => {
    const w = world({
      items: [
        ['TSK-1', 'done'],
        ['TSK-2', 'done'],
      ],
      links: [link(12, 'TSK-1'), link(13, 'TSK-2')],
      issues: [issue(12), issue(13)],
    })
    const close = w.source.close
    w.source.close = async (key) => {
      if (key === `${URL}12`) throw new Error('403')
      return close(key)
    }
    const failed: string[] = []
    await w.sync((ref) => failed.push(ref))
    expect(failed).toEqual(['TSK-1'])
    expect(w.said).toEqual([`${URL}13: closed`])
  })

  it('keeps what a person chose when they move the item to done while the issues are being read', async () => {
    const w = world({
      items: [['TSK-1', 'to-do']],
      links: [link(12, 'TSK-1')],
      issues: [issue(12)],
    })
    const listed = w.source.list
    // The person's move lands while the round waits on the source: the words are saved, then
    // the item moves, as the board's move does.
    w.source.list = async () => {
      const open = await listed()
      w.links.set(`${URL}12`, link(12, 'TSK-1', false, { closing: 'Fixed by hand.' }))
      const item = w.items.get('TSK-1')
      if (item !== undefined) item.status = 'done'
      return open
    }
    await w.sync()
    expect(w.said).toEqual([`${URL}12: Fixed by hand.`, `${URL}12: closed`])
  })

  it('closes without a word when nobody chose one, whatever the agents said (D158)', async () => {
    const w = world({
      items: [['TSK-1', 'done']],
      links: [link(12, 'TSK-1')],
      issues: [issue(12)],
      runs: [run({ outcome: 'succeeded', summary: 'Built it.' })],
    })
    await w.sync()
    expect(w.said).toEqual([`${URL}12: closed`])
  })

  it('moves the item to done when the issue is closed over there, and says nothing there (D158)', async () => {
    const w = world({
      items: [
        ['TSK-1', 'in-progress'],
        ['TSK-2', 'to-do'],
      ],
      links: [link(12, 'TSK-1'), link(13, 'TSK-2')],
      issues: [issue(12, true), issue(13, true)],
      runs: [run({ outcome: 'succeeded', summary: 'Built it.' })],
    })
    await w.sync()
    expect(w.items.get('TSK-1')?.status).toBe('done')
    expect(w.items.get('TSK-2')?.status).toBe('done')
    expect(w.log).toEqual([
      'TSK-1: Moved IN-PROGRESS → DONE: the issue was closed.',
      'TSK-2: Moved TO-DO → DONE: the issue was closed.',
    ])
    expect(w.authors).toEqual(['engine system', 'engine system'])
    expect(w.said).toEqual([])
    expect([...w.links.values()].every((l) => l.closed)).toBe(true)
  })

  it('moves the item back to the entry station when the issue is reopened over there', async () => {
    const w = world({
      items: [['TSK-1', 'done']],
      links: [link(12, 'TSK-1', true)],
      issues: [issue(12)],
    })
    await w.sync()
    expect(w.items.get('TSK-1')?.status).toBe('to-do')
    expect(w.links.get(`${URL}12`)?.closed).toBe(false)
    expect(w.said).toEqual([])
  })

  it('reopens the issue when a person takes the item out of done', async () => {
    const w = world({
      items: [['TSK-1', 'in-progress']],
      links: [link(12, 'TSK-1', true)],
      issues: [issue(12, true)],
    })
    await w.sync()
    expect(w.said).toEqual([`${URL}12: reopened`])
    expect(w.links.get(`${URL}12`)?.closed).toBe(false)
  })

  it('lets the issue win a round where both sides moved', async () => {
    const w = world({
      items: [['TSK-1', 'done']],
      links: [link(12, 'TSK-1')],
      issues: [issue(12, true)],
    })
    await w.sync()
    expect(w.said).toEqual([])
    expect(w.log).toEqual([])
    expect(w.links.get(`${URL}12`)?.closed).toBe(true)
  })

  it('leaves alone an item deleted on the board, an issue gone, and one only out of the list', async () => {
    const theirs = { ...issue(14), title: 'theirs' }
    const w = world({
      items: [
        ['TSK-2', 'in-progress'],
        ['TSK-3', 'in-progress'],
      ],
      links: [link(12, 'TSK-1'), link(13, 'TSK-2'), link(14, 'TSK-3')],
      issues: [issue(12), theirs],
    })
    await w.sync()
    expect(w.items.size).toBe(2)
    expect(w.items.get('TSK-2')?.status).toBe('in-progress')
    expect(w.items.get('TSK-3')?.status).toBe('in-progress')
    expect(w.said).toEqual([])
    expect([...w.links.values()].some((l) => l.closed)).toBe(false)
  })

  it('tries again next round when someone moved the item meanwhile', async () => {
    const w = world({
      items: [['TSK-1', 'in-progress']],
      links: [link(12, 'TSK-1')],
      issues: [issue(12, true)],
      conflict: true,
    })
    await w.sync()
    expect(w.links.get(`${URL}12`)?.closed).toBe(false)
  })
})

describe('withSourcedItems (D154)', () => {
  it('hands an item brought in its issue and comments as sections and its link, and others as they are', async () => {
    const w = world({
      items: [
        ['TSK-1', 'to-do'],
        ['TSK-2', 'to-do'],
      ],
      links: [link(12, 'TSK-1')],
      issues: [issue(12)],
    })
    const source: SourcePort = {
      ...w.source,
      get: async (key) => ({
        issue: { ...issue(12), key },
        comments: [{ author: 'eli', createdAt: '2026-12-05T03:00:00Z', body: 'Use the old API.' }],
      }),
    }
    const tracker = withSourcedItems(
      trackerStub({ get: async (ref) => ({ ...(w.items.get(ref) as WorkUnit) }) }),
      source,
      w.store,
    )
    const brought = await tracker.get('TSK-1')
    expect(brought.sections).toEqual([
      { name: `#12 · ${URL}12`, body: 'Body 12' },
      { name: 'eli on #12, 2026-12-05T03:00:00Z', body: 'Use the old API.' },
    ])
    expect(brought.url).toBe(`${URL}12`)
    const local = await tracker.get('TSK-2')
    expect(local.sections).toBeUndefined()
    expect(local.url).toBeUndefined()
  })
})

describe('withSourcedItems on whose an item is (D158)', () => {
  const sourced = (engineTakes?: string) => {
    const w = world({
      items: [
        ['TSK-1', 'to-do'],
        ['TSK-2', 'to-do'],
        ['TSK-3', 'to-do'],
      ],
      links: [
        link(12, 'TSK-1', false, { assignees: ['amy', 'eli'] }),
        link(13, 'TSK-2', false, { assignees: ['amy'] }),
      ],
    })
    const source: SourcePort = {
      ...w.source,
      ...(engineTakes === undefined ? {} : { assignee: engineTakes }),
      people: async () => [{ id: 'eli', name: 'eli', avatar: 'https://a/eli.png' }],
    }
    return withSourcedItems(
      trackerStub({
        get: async (ref) => ({ ...(w.items.get(ref) as WorkUnit) }),
        list: async () => [...w.items.values()].map((u) => ({ ...u })),
      }),
      source,
      w.store,
    )
  }

  it("carries the issue's assignees, the engine's own first among them", async () => {
    const tracker = sourced('eli')
    expect(tracker.assignee).toBe('eli')
    const listed = await tracker.list('item', ['to-do'])
    expect(listed.map((u) => [u.ref, u.assignee, u.assignees])).toEqual([
      ['TSK-1', 'eli', ['amy', 'eli']],
      ['TSK-2', 'amy', ['amy']],
      ['TSK-3', undefined, undefined],
    ])
    expect(listed[0]?.assigneeName).toBe('eli')
    expect((await tracker.get('TSK-2')).assignee).toBe('amy')
  })

  it("takes everyone's when the source names nobody, and lists the source's people", async () => {
    const tracker = sourced()
    expect(tracker.assignee).toBeUndefined()
    expect((await tracker.list('item', ['to-do']))[0]?.assignee).toBe('amy')
    expect(await tracker.people?.()).toEqual([
      { id: 'eli', name: 'eli', avatar: 'https://a/eli.png' },
    ])
  })
})

describe('syncSource against a list that lags (D154)', () => {
  it('reads the issue before taking a closed one still listed as reopened', async () => {
    const w = world({
      items: [['TSK-1', 'done']],
      links: [link(12, 'TSK-1', true)],
      issues: [issue(12, true)],
    })
    // Closed a moment ago, still in the list.
    w.source.list = async () => [issue(12)]
    await w.sync()
    expect(w.items.get('TSK-1')?.status).toBe('done')
    expect(w.links.get(`${URL}12`)?.closed).toBe(true)
  })
})

describe('epics as issues others sit under (D207)', () => {
  const epicIssue = (n: number, title = `Epic ${n}`): SourceIssue => ({
    ...issue(n),
    title,
    nests: true,
  })

  it('takes an issue others sit under as an epic, not an item, and follows its title', async () => {
    const w = world({ nesting: true, issues: [epicIssue(20, 'Billing')] })
    await w.sync()
    expect(w.items.size).toBe(0)
    expect(w.epics).toEqual([{ ref: 'EPIC-1', title: 'Billing', issue: `${URL}20` }])
    w.issues.set(`${URL}20`, epicIssue(20, 'Payments'))
    await w.sync()
    expect(w.epics.map((e) => e.title)).toEqual(['Payments'])
    expect(w.items.size).toBe(0)
  })

  it('leaves a title just changed here while the list is behind', async () => {
    const w = world({
      nesting: true,
      issues: [epicIssue(20, 'Payments')],
      epics: [{ ref: 'EPIC-1', title: 'Payments', issue: `${URL}20` }],
    })
    w.source.list = async () => [epicIssue(20, 'Billing')]
    await w.sync()
    expect(w.epics.map((e) => e.title)).toEqual(['Payments'])
  })

  it('does not bring back an epic deleted here while the list still shows its issue open', async () => {
    const w = world({ nesting: true, issues: [{ ...epicIssue(20), closed: true }] })
    w.source.list = async () => [epicIssue(20)]
    await w.sync()
    expect(w.epics).toEqual([])
    expect(w.items.size).toBe(0)
  })

  it('puts an item under the epic its issue sits under, as read off the issue itself', async () => {
    const w = world({
      nesting: true,
      items: [['TSK-1', 'to-do']],
      links: [link(12, 'TSK-1')],
      issues: [epicIssue(20, 'Billing'), { ...issue(12), parent: `${URL}20` }],
      epics: [{ ref: 'EPIC-1', title: 'Billing', issue: `${URL}20` }],
    })
    await w.sync()
    expect(w.under.get('TSK-1')).toBe('EPIC-1')
    expect(w.log).toEqual(['TSK-1: Put under the epic **Billing** on #12.'])

    // Moved out here a moment ago: the list is behind, the issue itself is not.
    w.under.delete('TSK-1')
    w.issues.set(`${URL}12`, issue(12))
    w.source.list = async () => [epicIssue(20, 'Billing'), { ...issue(12), parent: `${URL}20` }]
    await w.sync()
    expect(w.under.has('TSK-1')).toBe(false)

    // Taken out over there.
    w.under.set('TSK-1', 'EPIC-1')
    w.source.list = async () => [epicIssue(20, 'Billing'), issue(12)]
    await w.sync()
    expect(w.under.has('TSK-1')).toBe(false)
    expect(w.log.at(-1)).toBe('TSK-1: Taken out of its epic on #12.')
  })

  it('keeps an item under an epic souzu keeps alone, and nests nothing where issues do not', async () => {
    const w = world({
      nesting: true,
      items: [['TSK-1', 'to-do']],
      links: [link(12, 'TSK-1')],
      issues: [issue(12)],
      epics: [{ ref: 'EPIC-1', title: 'Mine' }],
      under: [['TSK-1', 'EPIC-1']],
    })
    await w.sync()
    expect(w.under.get('TSK-1')).toBe('EPIC-1')

    // A source whose issues do not nest brings every one in as an item.
    const flat = world({ issues: [epicIssue(20)] })
    await flat.sync()
    expect(flat.items.size).toBe(1)
  })
})

describe('a card and its issue saying the same (D233)', () => {
  // The issues over there take changes, and the board is wired as the server does it.
  const both = () => {
    const w = world({
      items: [
        ['TSK-1', 'to-do'],
        ['TSK-2', 'to-do'],
      ],
      links: [link(12, 'TSK-1', false, { assignees: ['amy', 'eli'] })],
      issues: [issue(12, false, ['amy', 'eli'])],
    })
    const at = (key: string) => w.issues.get(key) as SourceIssue
    const source: SourcePort = Object.assign(w.source, {
      people: async () => ['eli', 'amy', 'bo'].map((id) => ({ id, name: id })),
      retitle: async (key: string, title: string) => void (at(key).title = title),
      assign: async (key: string, assignees: readonly string[]) => (at(key).assignees = assignees),
      setDueDate: async (key: string, day: string | undefined) => {
        const { dueDate: _, ...rest } = at(key)
        w.issues.set(key, { ...rest, ...(day === undefined ? {} : { dueDate: day }) })
      },
    } satisfies Partial<SourcePort>)
    const board = withLocalDueDates(withSourcedItems(w.tracker, source, w.store), w.store, source)
    return { ...w, board, theirs: () => at(`${URL}12`) }
  }

  it('assigns on the issue, in place of the one shown, and here for a card without an issue', async () => {
    const { board, theirs, links } = both()
    const given = await board.assign?.('TSK-1', 'bo')
    expect(theirs().assignees).toEqual(['bo', 'eli'])
    expect(links.get(`${URL}12`)?.assignees).toEqual(['bo', 'eli'])
    expect(given?.assignee).toBe('bo')
    expect((await board.assign?.('TSK-1', undefined))?.assignee).toBe('eli')
    expect((await board.assign?.('TSK-1', undefined))?.assignee).toBeUndefined()
    expect(theirs().assignees).toEqual([])
    expect((await board.assign?.('TSK-2', 'amy'))?.assignee).toBe('amy')
    expect((await board.list('item', stations)).map((i) => i.assignee)).toEqual([undefined, 'amy'])
    await expect(board.assign?.('TSK-1', 'zoe')).rejects.toThrow('zoe is not someone')
  })

  it('renames the issue with the card, and not on an edit refused as late', async () => {
    const { board, theirs, sync, items } = both()
    await expect(board.updateItem('TSK-1', '0', { title: 'Late' })).rejects.toBeInstanceOf(
      EditConflict,
    )
    expect(theirs().title).toBe('Issue 12')
    await board.updateItem('TSK-1', '1', { title: 'Ours' })
    expect(theirs().title).toBe('Ours')
    await sync()
    expect(items.get('TSK-1')?.title).toBe('Ours')
  })

  it('follows a title and a due day changed over there, and a list that lags undoes nothing', async () => {
    const { board, theirs, sync, items, due, source } = both()
    await board.setDueDate?.('TSK-1', '2027-01-15')
    expect(theirs().dueDate).toBe('2027-01-15')
    const { list } = source
    source.list = async () => [issue(12, false, ['amy', 'eli'])]
    await sync()
    expect(due.get('TSK-1')).toBe('2027-01-15')
    source.list = list
    Object.assign(theirs(), { title: 'Theirs', dueDate: '2027-02-01' })
    await sync()
    expect(items.get('TSK-1')?.title).toBe('Theirs')
    expect(due.get('TSK-1')).toBe('2027-02-01')
    await board.setDueDate?.('TSK-1', undefined)
    expect(theirs().dueDate).toBeUndefined()
    await sync()
    expect(due.has('TSK-1')).toBe(false)
  })
})
