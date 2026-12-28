import type { Run } from '../domain/run'
import type { StatusChange } from '../domain/status-history'
import type { Ref } from '../domain/work-unit'
import type { BoardDoc, SettingsDoc, StorePort } from './ports/store'

const BOARD_DOCS: readonly string[] = ['flow', 'tracker', 'board', 'roadmap'] satisfies BoardDoc[]

// One board's view of the store (D155): its Runs, stations, source links, sprints, epics and
// its own flow, tracker and board documents, kept apart from every other board's by a prefix
// on each ref and a suffix on each document. Accounts, sessions, tokens, the pause and the
// instance-wide settings are the whole engine's and pass through. Two boards can both have a
// TSK-1.
export function scopedStore(store: StorePort, board: string): StorePort {
  const prefix = `${board}/`
  const into = (ref: Ref): Ref => `${prefix}${ref}`
  const mine = (ref: Ref): boolean => ref.startsWith(prefix)
  const out = (ref: Ref): Ref => ref.slice(prefix.length)
  const run = (r: Run): Run => ({ ...r, target: out(r.target), item: out(r.item) })
  const doc = (d: SettingsDoc): SettingsDoc =>
    BOARD_DOCS.includes(d) ? (`${d}@${board}` as SettingsDoc) : d
  return Object.assign(Object.create(store) as StorePort, {
    createRun: async (r: Parameters<StorePort['createRun']>[0]) =>
      run(await store.createRun({ ...r, target: into(r.target), item: into(r.item) })),
    getRun: async (id: string) => run(await store.getRun(id)),
    liveRuns: async () => (await store.liveRuns()).filter((r) => mine(r.target)).map(run),
    runsFor: async (target: Ref) => (await store.runsFor(into(target))).map(run),
    runsSince: async (at: string) =>
      (await store.runsSince(at)).filter((r) => mine(r.target)).map(run),
    latestRunsEndedIn: async (outcome: string) =>
      (await store.latestRunsEndedIn(outcome)).filter((r) => mine(r.target)).map(run),
    latestSettings: (d: SettingsDoc) => store.latestSettings(doc(d)),
    saveSettings: (d: SettingsDoc, expected: number | undefined, value: unknown, by: string) =>
      store.saveSettings(doc(d), expected, value, by),
    settingsHistory: (d: SettingsDoc) => store.settingsHistory(doc(d)),
    unitStatuses: async (refs: readonly Ref[]) =>
      Object.fromEntries(
        Object.entries(await store.unitStatuses(refs.map(into))).map(([r, s]) => [out(r), s]),
      ),
    setUnitStatus: (
      ref: Ref,
      ...rest: Parameters<StorePort['setUnitStatus']> extends [Ref, ...infer R] ? R : never
    ) => store.setUnitStatus(into(ref), ...rest),
    sourceLinks: async () =>
      (await store.sourceLinks())
        .filter((l) => mine(l.ref))
        .map((l) => ({ ...l, ref: out(l.ref) })),
    saveSourceLink: (link: Parameters<StorePort['saveSourceLink']>[0]) =>
      store.saveSourceLink({ ...link, ref: into(link.ref) }),
    sprints: async () =>
      (await store.sprints()).filter((s) => mine(s.id)).map((s) => ({ ...s, id: out(s.id) })),
    saveSprint: (sprint: Parameters<StorePort['saveSprint']>[0]) =>
      store.saveSprint({ ...sprint, id: into(sprint.id) }),
    itemSprints: async (refs: readonly Ref[]) =>
      Object.fromEntries(
        Object.entries(await store.itemSprints(refs.map(into))).map(([r, s]) => [out(r), out(s)]),
      ),
    epics: async () =>
      (await store.epics()).filter((e) => mine(e.ref)).map((e) => ({ ...e, ref: out(e.ref) })),
    saveEpic: (epic: Parameters<StorePort['saveEpic']>[0]) =>
      store.saveEpic({ ...epic, ref: into(epic.ref) }),
    deleteEpic: (ref: Ref) => store.deleteEpic(into(ref)),
    itemEpics: async (refs: readonly Ref[]) =>
      Object.fromEntries(
        Object.entries(await store.itemEpics(refs.map(into))).map(([r, e]) => [out(r), out(e)]),
      ),
    setItemEpic: (refs: readonly Ref[], epic: Ref | undefined) =>
      store.setItemEpic(refs.map(into), epic === undefined ? undefined : into(epic)),
    itemAssignees: async (refs: readonly Ref[]) =>
      Object.fromEntries(
        Object.entries(await store.itemAssignees(refs.map(into))).map(([r, a]) => [out(r), a]),
      ),
    setItemAssignee: (ref: Ref, userId: string | undefined) =>
      store.setItemAssignee(into(ref), userId),
    itemDueDates: async (refs: readonly Ref[]) =>
      Object.fromEntries(
        Object.entries(await store.itemDueDates(refs.map(into))).map(([r, d]) => [out(r), d]),
      ),
    itemCriteria: async (refs: readonly Ref[]) =>
      Object.fromEntries(
        Object.entries(await store.itemCriteria(refs.map(into))).map(([r, t]) => [out(r), t]),
      ),
    setItemCriteria: (ref: Ref, text: string | undefined) => store.setItemCriteria(into(ref), text),
    setItemDueDate: (ref: Ref, day: string | undefined) => store.setItemDueDate(into(ref), day),
    statusHistory: async (refs: readonly Ref[]) =>
      Object.fromEntries(
        Object.entries(await store.statusHistory(refs.map(into))).map(([r, h]) => [out(r), h]),
      ),
    everyStatusHistory: async () =>
      Object.fromEntries(
        Object.entries(await store.everyStatusHistory())
          .filter(([r]) => mine(r))
          .map(([r, h]) => [out(r), h]),
      ),
    addStatusChange: (ref: Ref, change: StatusChange) => store.addStatusChange(into(ref), change),
    setStatusHistory: (ref: Ref, changes: readonly StatusChange[]) =>
      store.setStatusHistory(into(ref), changes),
    roadmapPhases: async () =>
      (await store.roadmapPhases())
        .filter((p) => mine(p.id))
        .map((p) => ({ ...p, id: out(p.id), epic: out(p.epic) })),
    savePhase: (phase: Parameters<StorePort['savePhase']>[0]) =>
      store.savePhase({ ...phase, id: into(phase.id), epic: into(phase.epic) }),
    deletePhase: (id: string) => store.deletePhase(into(id)),
    epicPlacements: async () =>
      (await store.epicPlacements())
        .filter((p) => mine(p.epic))
        .map((p) => ({ ...p, epic: out(p.epic) })),
    savePlacement: (placement: Parameters<StorePort['savePlacement']>[0]) =>
      store.savePlacement({ ...placement, epic: into(placement.epic) }),
    forgetEpic: (epic: Ref) => store.forgetEpic(into(epic)),
    archivedItems: async () =>
      (await store.archivedItems())
        .filter((a) => mine(a.ref))
        .map((a) => ({ ...a, ref: out(a.ref) })),
    setArchived: (refs: readonly Ref[], at: string | undefined) =>
      store.setArchived(refs.map(into), at),
    setItemSprint: (refs: readonly Ref[], sprint: string | undefined, at: string) =>
      store.setItemSprint(refs.map(into), sprint === undefined ? undefined : into(sprint), at),
    everySprintMove: async () =>
      Object.fromEntries(
        Object.entries(await store.everySprintMove())
          .filter(([r]) => mine(r))
          .map(([r, moves]) => [out(r), moves.map((m) => ({ ...m, sprints: m.sprints.map(out) }))]),
      ),
    forgetItemSprint: (ref: Ref) => store.forgetItemSprint(into(ref)),
    itemEstimates: async (refs: readonly Ref[]) =>
      Object.fromEntries(
        Object.entries(await store.itemEstimates(refs.map(into))).map(([r, e]) => [out(r), e]),
      ),
    setItemEstimate: (ref: Ref, points: number | undefined) =>
      store.setItemEstimate(into(ref), points),
  } satisfies Partial<StorePort>)
}
