import type { Ref, WorkUnit } from './work-unit'

// In place of an epic's ref: the items under none.
export const NO_EPIC = 'none'

// Which cards a board narrows to (D220). Each part left out or empty lets every card through;
// several in one part mean any of them, and every part has to match.
export interface CardFilter {
  text?: string
  epics?: readonly Ref[]
  // Category ids of the roadmap.
  categories?: readonly string[]
  tags?: readonly string[]
}

// Where the roadmap has an epic.
export interface EpicPlace {
  ref: Ref
  category?: string
  tag?: string
}

// Every word is in the ref or the title, in any order and either case.
export function mentions(item: Pick<WorkUnit, 'ref' | 'title'>, text: string): boolean {
  const found = `${item.ref} ${item.title}`.toLowerCase()
  return text
    .toLowerCase()
    .split(/\s+/)
    .every((word) => found.includes(word))
}

export function passesFilter(
  item: Pick<WorkUnit, 'ref' | 'title' | 'epic'>,
  filter: CardFilter,
  places: ReadonlyMap<Ref, EpicPlace>,
): boolean {
  const any = (wanted: readonly string[] | undefined, has: string | undefined): boolean =>
    wanted === undefined || wanted.length === 0 || (has !== undefined && wanted.includes(has))
  const place = item.epic === undefined ? undefined : places.get(item.epic.ref)
  return (
    mentions(item, filter.text ?? '') &&
    any(filter.epics, item.epic?.ref ?? NO_EPIC) &&
    any(filter.categories, place?.category) &&
    any(filter.tags, place?.tag)
  )
}
