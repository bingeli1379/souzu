import type { TrackerStatus } from './ports/tracker'

// "In Progress", "in-progress" and "IN PROGRESS" are one name.
const plain = (name: string): string => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

// Which of the tracker's statuses each station or task status is by name (D224), its id
// counting too, so a flow in English finds a tracker's own English names behind translated
// ones. Two of one name: the first, as the tracker's board shows them. Those with none are
// left out.
export function matchStatuses(
  wanted: readonly { id: string; name: string }[],
  held: readonly TrackerStatus[],
): Record<string, string> {
  const matched: Record<string, string> = {}
  for (const { id, name } of wanted) {
    const names = [plain(name), plain(id)]
    const found = held.find((s) =>
      [s.name, ...(s.aliases ?? [])].some((n) => names.includes(plain(n))),
    )
    if (found !== undefined) matched[id] = found.key
  }
  return matched
}

// The rest put where their neighbour is, in the flow's order: the one before, or the next for
// those ahead of the first. Statuses may share one of the tracker's (D104).
export function shareStatuses(
  order: readonly string[],
  keys: Readonly<Record<string, string>>,
): Record<string, string> {
  const shared: Record<string, string> = {}
  let near = order.map((id) => keys[id]).find((key) => key !== undefined)
  for (const id of order) {
    near = keys[id] ?? near
    if (near !== undefined) shared[id] = near
  }
  return shared
}
