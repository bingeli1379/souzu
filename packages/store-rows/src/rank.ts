// A double holds about 16 digits, so halving one gap runs out after about 50 moves into the same
// spot: the midpoint lands on an end and the move silently does nothing. Under this gap the items
// are renumbered first, which still splits cleanly with ranks into the billions.
const MIN_RANK_GAP = 1e-6

// The rank that puts an item next to the anchor: halfway to the anchor's neighbour on that side,
// or one past the anchor at an end. Undefined when the gap is too small to split: renumber, then ask
// again. An item sharing the anchor's rank, as two made at the same moment do, has to be handed in
// as the neighbour: there is no gap at all.
export function rankNextTo(
  anchor: number,
  neighbour: number | undefined,
  before: boolean,
): number | undefined {
  if (neighbour === undefined) return anchor + (before ? -1 : 1)
  if (Math.abs(anchor - neighbour) < MIN_RANK_GAP) return undefined
  return (anchor + neighbour) / 2
}
