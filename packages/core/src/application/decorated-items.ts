import type { Kind, Ref, WorkUnit } from '../domain/work-unit'
import type { TrackerPort } from './ports/tracker'

// The changes to one field of an item, each there only where the tracker has it. A layer that puts
// something on items passes them all through `one`, or an item handed back by a change lacks it.
export function fieldChanges(
  tracker: TrackerPort,
  one: (unit: WorkUnit) => WorkUnit | Promise<WorkUnit>,
): Partial<TrackerPort> {
  type Change = 'assign' | 'setEpic' | 'setDueDate' | 'setEstimate'
  const through = <K extends Change>(name: K): Pick<TrackerPort, K> | undefined =>
    tracker[name] === undefined
      ? undefined
      : ({
          [name]: async (ref: Ref, to: never) => one((await tracker[name]?.(ref, to)) as WorkUnit),
        } as unknown as Pick<TrackerPort, K>)
  return {
    ...through('assign'),
    ...through('setEpic'),
    ...through('setDueDate'),
    ...through('setEstimate'),
  }
}

// Every answer of a tracker that holds items, with `add` putting on them what the store keeps
// beside it, e.g. who one is assigned to; `forget` drops that with the item.
export function decoratedItems(
  tracker: TrackerPort,
  add: (units: WorkUnit[]) => Promise<WorkUnit[]>,
  forget: (ref: Ref) => Promise<void>,
): Partial<TrackerPort> & { one: (unit: WorkUnit) => Promise<WorkUnit> } {
  const one = async (unit: WorkUnit): Promise<WorkUnit> => (await add([unit]))[0] as WorkUnit
  return {
    one,
    list: async (kind: Kind, statuses: readonly string[]) =>
      add(await tracker.list(kind, statuses)),
    get: async (ref) => one(await tracker.get(ref)),
    transition: async (...args) => one(await tracker.transition(...args)),
    updateItem: async (...args) => one(await tracker.updateItem(...args)),
    addLabel: async (ref, label) => one(await tracker.addLabel(ref, label)),
    removeLabel: async (ref, label) => one(await tracker.removeLabel(ref, label)),
    ...fieldChanges(tracker, one),
    async deleteItem(ref) {
      await tracker.deleteItem(ref)
      await forget(ref)
    },
  }
}
