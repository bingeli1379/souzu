import { describe, expect, it } from 'vite-plus/test'
import type { SourceLink } from '../domain/source-link'
import type { Kind, WorkUnit } from '../domain/work-unit'
import { storeStub } from '../testing/store-stub'
import { trackerStub } from '../testing/tracker-stub'
import { InvalidInput } from './invalid-input'
import { withLocalEpics } from './local-epics'
import { NotFound } from './not-found'
import type { SourcePort } from './ports/source'
import type { KeptEpic } from './ports/store'

const unit = (ref: string, parent?: string): WorkUnit => ({
  ref,
  kind: parent === undefined ? 'item' : 'task',
  ...(parent === undefined ? {} : { parent }),
  title: ref,
  body: '',
  status: 'to-do',
  labels: [],
  version: '1',
})

// A tracker holding units, and a store keeping epics and which epic each item is under;
// with a source, the items' issues and where each sits under over there.
function setup(units: WorkUnit[], source?: SourcePort, links: SourceLink[] = []) {
  const epics: KeptEpic[] = []
  const under = new Map<string, string>()
  const store = storeStub({
    sourceLinks: () => Promise.resolve(links),
    epics: () => Promise.resolve(epics.map((e) => ({ ...e }))),
    saveEpic: (e) => {
      const at = epics.findIndex((x) => x.ref === e.ref)
      if (at === -1) epics.push(e)
      else epics[at] = e
      return Promise.resolve()
    },
    deleteEpic: (ref) => {
      epics.splice(
        epics.findIndex((e) => e.ref === ref),
        1,
      )
      for (const [item, epic] of under) if (epic === ref) under.delete(item)
      return Promise.resolve()
    },
    itemEpics: (refs) =>
      Promise.resolve(
        Object.fromEntries(refs.flatMap((r) => (under.has(r) ? [[r, under.get(r) ?? '']] : []))),
      ),
    setItemEpic: (refs, epic) => {
      for (const r of refs)
        if (epic === undefined) under.delete(r)
        else under.set(r, epic)
      return Promise.resolve()
    },
  })
  const find = (ref: string): WorkUnit => {
    const u = units.find((x) => x.ref === ref)
    if (u === undefined) throw new NotFound(ref)
    return u
  }
  const raw = trackerStub({
    list: (kind: Kind) => Promise.resolve(units.filter((u) => u.kind === kind)),
    get: (ref) => Promise.resolve(find(ref)),
    updateItem: (ref, _v, { title = find(ref).title }) => Promise.resolve({ ...find(ref), title }),
    deleteItem: (ref) => {
      units.splice(units.indexOf(find(ref)), 1)
      return Promise.resolve()
    },
  })
  return { tracker: withLocalEpics(raw, store, source), epics, under }
}

describe('a local board with epics (D207)', () => {
  it('numbers epics on their own, and puts the epic on every item handed back', async () => {
    const { tracker } = setup([unit('X-1'), unit('X-2'), unit('X-3', 'X-1')])
    const billing = await tracker.createEpic!('  Billing ')
    const search = await tracker.createEpic!('Search')
    expect([billing, search]).toEqual([
      { ref: 'EPIC-1', title: 'Billing' },
      { ref: 'EPIC-2', title: 'Search' },
    ])
    expect(await tracker.epics!()).toEqual([billing, search])

    expect((await tracker.setEpic!('X-1', 'EPIC-1')).epic).toEqual(billing)
    expect((await tracker.list('item', ['to-do'])).map((i) => i.epic?.ref)).toEqual([
      'EPIC-1',
      undefined,
    ])
    expect((await tracker.get('X-1')).epic).toEqual(billing)
    expect((await tracker.updateItem('X-1', '1', { title: 'Renamed' })).epic).toEqual(billing)
    // A task is never under an epic: its item is.
    expect((await tracker.list('task', ['to-do']))[0]?.epic).toBeUndefined()

    await tracker.setEpic!('X-1', undefined)
    expect((await tracker.get('X-1')).epic).toBeUndefined()
  })

  it('renames, and deleting one leaves its items under none and frees the last number', async () => {
    const { tracker, under } = setup([unit('X-1')])
    await tracker.createEpic!('Billing')
    await tracker.createEpic!('Search')
    await tracker.setEpic!('X-1', 'EPIC-2')
    expect(await tracker.renameEpic!('EPIC-2', 'Find')).toEqual({ ref: 'EPIC-2', title: 'Find' })
    expect((await tracker.get('X-1')).epic?.title).toBe('Find')

    await tracker.deleteEpic!('EPIC-2')
    expect(under.size).toBe(0)
    expect((await tracker.get('X-1')).epic).toBeUndefined()
    expect((await tracker.createEpic!('Again')).ref).toBe('EPIC-2')
  })

  it('refuses a blank title, an unknown epic, and a task', async () => {
    const { tracker } = setup([unit('X-1'), unit('X-2', 'X-1')])
    await expect(tracker.createEpic!('  ')).rejects.toBeInstanceOf(InvalidInput)
    await expect(tracker.setEpic!('X-1', 'EPIC-9')).rejects.toBeInstanceOf(NotFound)
    await expect(tracker.renameEpic!('EPIC-9', 'x')).rejects.toBeInstanceOf(NotFound)
    await expect(tracker.deleteEpic!('EPIC-9')).rejects.toBeInstanceOf(NotFound)
    await tracker.createEpic!('Billing')
    await expect(tracker.setEpic!('X-2', 'EPIC-1')).rejects.toBeInstanceOf(NotFound)
    await expect(tracker.renameEpic!('EPIC-1', '')).rejects.toBeInstanceOf(InvalidInput)
  })

  it('takes a deleted item out of its epic', async () => {
    const { tracker, under } = setup([unit('X-1')])
    await tracker.createEpic!('Billing')
    await tracker.setEpic!('X-1', 'EPIC-1')
    await tracker.deleteItem('X-1')
    expect(under.size).toBe(0)
  })
})

describe('epics as issues others sit under (D207)', () => {
  const URL = 'https://github.com/o/r/issues/'
  function nestingSource(fail = false) {
    const done: string[] = []
    let n = 20
    const source: SourcePort = {
      list: () => Promise.resolve([]),
      get: () => Promise.resolve(undefined),
      comment: () => Promise.resolve(),
      reopen: () => Promise.resolve(),
      close: (key) => (done.push(`close ${key}`), Promise.resolve()),
      createIssue: (title) => {
        const key = `${URL}${n++}`
        done.push(`open ${key} ${title}`)
        return Promise.resolve({
          key,
          name: '#',
          url: key,
          title,
          body: '',
          closed: false,
          assignees: [],
        })
      },
      retitle: (key, title) => (done.push(`retitle ${key} ${title}`), Promise.resolve()),
      setParent: (child, parent) => {
        if (fail) return Promise.reject(new Error('GitHub said no'))
        done.push(`nest ${child} under ${parent ?? 'none'}`)
        return Promise.resolve()
      },
    }
    return { source, done }
  }

  it('opens, renames and closes the issue over there, and nests the item’s issue under it', async () => {
    const { source, done } = nestingSource()
    const { tracker, epics } = setup([unit('X-1'), unit('X-2')], source, [
      { issue: `${URL}12`, ref: 'X-1', closed: false, assignees: [] },
    ])
    expect(await tracker.createEpic!('Billing')).toEqual({ ref: 'EPIC-1', title: 'Billing' })
    expect(epics).toEqual([{ ref: 'EPIC-1', title: 'Billing', issue: `${URL}20` }])
    await tracker.setEpic!('X-1', 'EPIC-1')
    await tracker.setEpic!('X-1', 'EPIC-1')
    // An item made here has no issue to nest.
    await tracker.setEpic!('X-2', 'EPIC-1')
    await tracker.setEpic!('X-1', undefined)
    await tracker.renameEpic!('EPIC-1', 'Payments')
    await tracker.deleteEpic!('EPIC-1')
    expect(done).toEqual([
      `open ${URL}20 Billing`,
      `nest ${URL}12 under ${URL}20`,
      `nest ${URL}12 under none`,
      `retitle ${URL}20 Payments`,
      `close ${URL}20`,
    ])
  })

  it('changes nothing here when the write over there fails', async () => {
    const { source } = nestingSource(true)
    const { tracker, under } = setup([unit('X-1')], source, [
      { issue: `${URL}12`, ref: 'X-1', closed: false, assignees: [] },
    ])
    await tracker.createEpic!('Billing')
    await expect(tracker.setEpic!('X-1', 'EPIC-1')).rejects.toThrow('GitHub said no')
    expect(under.size).toBe(0)
  })
})
