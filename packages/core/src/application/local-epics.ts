import type { Epic, Kind, Ref, WorkUnit } from '../domain/work-unit'
import { InvalidInput } from './invalid-input'
import { NotFound } from './not-found'
import type { SourcePort } from './ports/source'
import type { KeptEpic, StorePort } from './ports/store'
import type { TrackerPort } from './ports/tracker'

const EPIC_REF = /^EPIC-(\d+)$/

// Epics are numbered on their own, never by the tracker's counter, which is the plugin's. The
// highest number goes on: one taken back by deleting the last epic is free again, as it left
// no item under it.
export function nextEpicRef(epics: readonly Epic[]): Ref {
  const last = Math.max(0, ...epics.map((e) => Number(EPIC_REF.exec(e.ref)?.[1] ?? 0)))
  return `EPIC-${String(last + 1)}`
}

const shown = (e: KeptEpic): Epic => ({ ref: e.ref, title: e.title })

// The epics of a tracker without its own (D207), kept in the store as local sprints are
// (D201): which epic an item is under rides on every item the tracker hands back, as Jira's
// does, so the card keeps its tag after any change. Where a source's issues nest, as GitHub's,
// each epic is an issue there too and an item under it is a sub-issue of it: every change is
// written there first, so a failed write leaves souzu as it was.
export function withLocalEpics(
  tracker: TrackerPort,
  store: StorePort,
  source?: SourcePort,
): TrackerPort {
  const nesting = source?.setParent === undefined ? undefined : source
  const titled = (title: string): string => {
    const t = title.trim()
    if (t === '') throw new InvalidInput('an epic needs a title')
    return t
  }
  const find = async (ref: Ref): Promise<KeptEpic> => {
    const epic = (await store.epics()).find((e) => e.ref === ref)
    if (epic === undefined) throw new NotFound(`there is no epic ${ref}`)
    return epic
  }
  const withEpics = async (units: WorkUnit[]): Promise<WorkUnit[]> => {
    const items = units.filter((u) => u.kind === 'item')
    if (items.length === 0) return units
    const [of, epics] = await Promise.all([store.itemEpics(items.map((i) => i.ref)), store.epics()])
    const byRef = new Map(epics.map((e) => [e.ref, e]))
    return units.map((u) => {
      const epic = u.kind === 'item' ? byRef.get(of[u.ref] ?? '') : undefined
      return epic === undefined ? u : { ...u, epic: shown(epic) }
    })
  }
  const withEpic = async (unit: WorkUnit): Promise<WorkUnit> =>
    (await withEpics([unit]))[0] as WorkUnit
  const assign = tracker.assign?.bind(tracker)

  return Object.assign(Object.create(tracker) as TrackerPort, {
    list: async (kind: Kind, statuses: readonly string[]) =>
      withEpics(await tracker.list(kind, statuses)),
    get: async (ref: Ref) => withEpic(await tracker.get(ref)),
    transition: async (...args: Parameters<TrackerPort['transition']>) =>
      withEpic(await tracker.transition(...args)),
    updateItem: async (...args: Parameters<TrackerPort['updateItem']>) =>
      withEpic(await tracker.updateItem(...args)),
    addLabel: async (ref: Ref, label: string) => withEpic(await tracker.addLabel(ref, label)),
    removeLabel: async (ref: Ref, label: string) => withEpic(await tracker.removeLabel(ref, label)),
    ...(assign === undefined
      ? {}
      : { assign: async (ref: Ref, to: string | undefined) => withEpic(await assign(ref, to)) }),
    async deleteItem(ref: Ref) {
      await tracker.deleteItem(ref)
      await store.setItemEpic([ref], undefined)
    },
    epics: async () => (await store.epics()).map(shown),
    itemsUnder: async (epics: readonly Ref[], statuses: readonly string[]) =>
      (await withEpics(await tracker.list('item', statuses))).filter(
        (i) => i.epic !== undefined && epics.includes(i.epic.ref),
      ),
    async setEpic(ref: Ref, epic: Ref | undefined) {
      const item = await tracker.get(ref)
      if (item.kind !== 'item') throw new NotFound(`${ref} is not an item`)
      const target = epic === undefined ? undefined : await find(epic)
      if ((await store.itemEpics([ref]))[ref] === epic) return withEpic(item)
      // An item brought in from an issue follows over there; under an epic with no issue of
      // its own, it sits under none there.
      const link =
        nesting === undefined ? undefined : (await store.sourceLinks()).find((l) => l.ref === ref)
      if (link !== undefined) await nesting?.setParent?.(link.issue, target?.issue)
      await store.setItemEpic([ref], epic)
      return withEpic(item)
    },
    async createEpic(title: string) {
      const name = titled(title)
      const issue = await nesting?.createIssue?.(name)
      const epic: KeptEpic = {
        ref: nextEpicRef(await store.epics()),
        title: name,
        ...(issue === undefined ? {} : { issue: issue.key }),
      }
      await store.saveEpic(epic)
      return shown(epic)
    },
    async renameEpic(ref: Ref, title: string) {
      const epic: KeptEpic = { ...(await find(ref)), title: titled(title) }
      if (epic.issue !== undefined) await nesting?.retitle?.(epic.issue, epic.title)
      await store.saveEpic(epic)
      return shown(epic)
    },
    // Closed over there, so the next sync does not bring it back as an epic.
    async deleteEpic(ref: Ref) {
      const epic = await find(ref)
      if (epic.issue !== undefined) await nesting?.close(epic.issue)
      await store.deleteEpic(ref)
    },
  } satisfies Partial<TrackerPort>)
}
