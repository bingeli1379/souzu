import type { Account } from '../domain/account'
import { seesBoard, type Board } from '../domain/board'
import type { Kind, Ref, WorkUnit } from '../domain/work-unit'
import { InvalidInput } from './invalid-input'
import { NotFound } from './not-found'
import type { StorePort } from './ports/store'
import type { Person, TrackerPort } from './ports/tracker'

const nameOf = (a: Account): string => a.displayName || a.username

// Who an item is assigned to on a tracker without assignees of its own (D218), kept in the
// store as its epic is (D207). The people are souzu's accounts that see the board. It says
// whose the item is and no more: the tracker has no assignee set, so the engine still takes
// everyone's. board is read on each use, as who sees it can change while the engine runs.
export function withLocalAssignees(
  tracker: TrackerPort,
  store: StorePort,
  board: () => Board,
): TrackerPort {
  const withAssignees = async (units: WorkUnit[]): Promise<WorkUnit[]> => {
    const refs = units.filter((u) => u.kind === 'item').map((u) => u.ref)
    if (refs.length === 0) return units
    const of = await store.itemAssignees(refs)
    if (Object.keys(of).length === 0) return units
    // Every account, so someone since disabled or taken off the board still reads by name; one
    // deleted leaves the item with nobody.
    const names = new Map((await store.listAccounts()).map((a) => [a.userId, nameOf(a)]))
    return units.map((u) => {
      const assignee = u.kind === 'item' ? of[u.ref] : undefined
      const assigneeName = assignee === undefined ? undefined : names.get(assignee)
      return assignee === undefined || assigneeName === undefined
        ? u
        : { ...u, assignee, assigneeName }
    })
  }
  const withAssignee = async (unit: WorkUnit): Promise<WorkUnit> =>
    (await withAssignees([unit]))[0] as WorkUnit
  const people = async (): Promise<Person[]> =>
    (await store.listAccounts())
      .filter((a) => !a.disabled && seesBoard(a, board()))
      .map((a) => ({ id: a.userId, name: nameOf(a) }))

  return Object.assign(Object.create(tracker) as TrackerPort, {
    list: async (kind: Kind, statuses: readonly string[]) =>
      withAssignees(await tracker.list(kind, statuses)),
    get: async (ref: Ref) => withAssignee(await tracker.get(ref)),
    transition: async (...args: Parameters<TrackerPort['transition']>) =>
      withAssignee(await tracker.transition(...args)),
    updateItem: async (...args: Parameters<TrackerPort['updateItem']>) =>
      withAssignee(await tracker.updateItem(...args)),
    addLabel: async (ref: Ref, label: string) => withAssignee(await tracker.addLabel(ref, label)),
    removeLabel: async (ref: Ref, label: string) =>
      withAssignee(await tracker.removeLabel(ref, label)),
    async deleteItem(ref: Ref) {
      await tracker.deleteItem(ref)
      await store.setItemAssignee(ref, undefined)
    },
    people,
    async assign(ref: Ref, assignee: string | undefined) {
      const item = await tracker.get(ref)
      if (item.kind !== 'item') throw new NotFound(`${ref} is not an item`)
      if (assignee !== undefined && !(await people()).some((p) => p.id === assignee))
        throw new InvalidInput(`${assignee} is not someone who sees this board`)
      await store.setItemAssignee(ref, assignee)
      return withAssignee(item)
    },
  } satisfies Partial<TrackerPort>)
}
