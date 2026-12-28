import type { StorePort } from '../application/ports/store'
import type { Sprint } from '../domain/sprint'

type SprintMethods = Pick<
  StorePort,
  | 'latestSettings'
  | 'sprints'
  | 'saveSprint'
  | 'itemSprints'
  | 'setItemSprint'
  | 'archivedItems'
  | 'setArchived'
>

// The store's sprint half in memory (D201), with what it holds open to the test.
export function sprintStore(): {
  methods: SprintMethods
  sprints: Sprint[]
  placed: Map<string, string>
  archived: Map<string, string>
} {
  const sprints: Sprint[] = []
  const placed = new Map<string, string>()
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
    setItemSprint: (refs, sprint) => {
      for (const r of refs)
        if (sprint === undefined) placed.delete(r)
        else placed.set(r, sprint)
      return Promise.resolve()
    },
  }
  return { methods, sprints, placed, archived }
}
