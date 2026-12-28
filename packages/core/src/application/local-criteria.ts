import type { Ref, WorkUnit } from '../domain/work-unit'
import { decoratedItems } from './decorated-items'
import { EditConflict } from './edit-conflict'
import { InvalidInput } from './invalid-input'
import type { ItemPatch, TrackerPort } from './ports/tracker'
import type { StorePort } from './ports/store'

export const CRITERIA = { id: 'acceptance-criteria', name: 'Acceptance criteria' }

// FNV-1a: only told apart from what it was a moment ago, and core runs in the browser too.
function mark(text: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193)
  return (hash >>> 0).toString(36)
}

// An item's acceptance criteria on a tracker without text fields beside the body, on a board
// that asks for them (D232). The section is there while empty, for a person to fill in. Its
// text counts in the version, as the body does: an edit must not run over someone else's.
export function withLocalCriteria(tracker: TrackerPort, store: StorePort): TrackerPort {
  const { one, ...items } = decoratedItems(
    tracker,
    async (units) => {
      const refs = units.filter((u) => u.kind === 'item').map((u) => u.ref)
      if (refs.length === 0) return units
      const kept = await store.itemCriteria(refs)
      return units.map((u): WorkUnit => {
        if (u.kind !== 'item') return u
        const body = kept[u.ref] ?? ''
        return {
          ...u,
          sections: [{ ...CRITERIA, body }, ...(u.sections ?? [])],
          version: body === '' ? u.version : `${u.version}~${mark(body)}`,
        }
      })
    },
    (ref) => store.setItemCriteria(ref, undefined),
  )
  return Object.assign(Object.create(tracker) as TrackerPort, items, {
    keepsSections: true as const,
    ...(tracker.assign === undefined
      ? {}
      : {
          assign: async (ref: Ref, to: string | undefined) =>
            one((await tracker.assign?.(ref, to)) as WorkUnit),
        }),
    ...(tracker.setDueDate === undefined
      ? {}
      : {
          setDueDate: async (ref: Ref, day: string | undefined) =>
            one((await tracker.setDueDate?.(ref, day)) as WorkUnit),
        }),
    async updateItem(ref: Ref, expectedVersion: string, patch: ItemPatch) {
      const { sections, ...rest } = patch
      const before = await tracker.get(ref)
      if (before.kind !== 'item') return tracker.updateItem(ref, expectedVersion, patch)
      const unknown = Object.keys(sections ?? {}).find((id) => id !== CRITERIA.id)
      if (unknown !== undefined) throw new InvalidInput(`${ref} has no text field ${unknown}`)
      const now = await one(before)
      if (now.version !== expectedVersion) throw new EditConflict(now)
      const written =
        rest.title === undefined && rest.body === undefined
          ? before
          : await tracker.updateItem(ref, before.version, rest)
      const text = sections?.[CRITERIA.id]
      if (text !== undefined)
        await store.setItemCriteria(ref, text.trim() === '' ? undefined : text)
      return one(written)
    },
  } satisfies Partial<TrackerPort>)
}
