import type { StorePort } from '../application/ports/store'
import type { Sprint } from '../domain/sprint'
import type { SprintMove } from '../domain/sprint-report'

type SprintMethods = Pick<
  StorePort,
  | 'latestSettings'
  | 'sprints'
  | 'saveSprint'
  | 'itemSprints'
  | 'setItemSprint'
  | 'everySprintMove'
  | 'forgetItemSprint'
  | 'archivedItems'
  | 'setArchived'
>

// The store's sprint half in memory (D201), with what it holds open to the test.
export function sprintStore(): {
  methods: SprintMethods
  sprints: Sprint[]
  placed: Map<string, string>
  moves: Record<string, SprintMove[]>
  archived: Map<string, string>
} {
  const sprints: Sprint[] = []
  const placed = new Map<string, string>()
  const moves: Record<string, SprintMove[]> = {}
  const archived = new Map<string, string>()
  const methods: SprintMethods = {
    // No roadmap, so no holidays.
    latestSettings: () => Promise.resolve(undefined),
    sprints: () => Promise.resolve(sprints.map((s) => ({ ...s }))),
    saveSprint: (s) => {
      const at = sprints.findIndex((x) => x.id === s.id)
      if (at === -1) sprints.push(s)
      else sprints[at] = s
      return Promise.resolve()
    },
    itemSprints: (refs) =>
      Promise.resolve(
        Object.fromEntries(refs.flatMap((r) => (placed.has(r) ? [[r, placed.get(r) ?? '']] : []))),
      ),
    archivedItems: () => Promise.resolve([...archived].map(([ref, at]) => ({ ref, at }))),
    setArchived: (refs, at) => {
      for (const r of refs)
        if (at === undefined) archived.delete(r)
        else if (!archived.has(r)) archived.set(r, at)
      return Promise.resolve()
    },
    everySprintMove: () => Promise.resolve(moves),
    forgetItemSprint: (ref) => {
      placed.delete(ref)
      delete moves[ref]
      return Promise.resolve()
    },
    setItemSprint: (refs, sprint, at) => {
      for (const r of refs) {
        if (placed.get(r) !== sprint)
          (moves[r] ??= []).push({ at, sprints: sprint === undefined ? [] : [sprint] })
        if (sprint === undefined) placed.delete(r)
        else placed.set(r, sprint)
      }
      return Promise.resolve()
    },
  }
  return { methods, sprints, placed, moves, archived }
}
