// The roadmap's time axis (D208). Days are YYYY-MM-DD in UTC, so a column never shifts with
// the browser's time zone; both ends of a phase or a holiday are days it covers.

export type Unit = 'week' | 'month' | 'quarter'

export interface Column {
  start: string
  // The last day it covers.
  end: string
  label: string
  // Pixels from the left of the axis, and wide.
  left: number
  width: number
}

const DAY_MS = 86_400_000
const at = (day: string): number => Date.parse(`${day}T00:00:00Z`)
const dayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10)

export const addDays = (day: string, n: number): string => dayOf(at(day) + n * DAY_MS)
export const daysBetween = (from: string, to: string): number =>
  Math.round((at(to) - at(from)) / DAY_MS)

// What a column of each unit is drawn as wide.
export const WIDTH: Record<Unit, number> = { week: 64, month: 112, quarter: 160 }

// The first day of the unit the day falls in: a week starts on Monday.
export function startOf(day: string, unit: Unit): string {
  const d = new Date(at(day))
  if (unit === 'week') return addDays(day, -((d.getUTCDay() + 6) % 7))
  const month = unit === 'month' ? d.getUTCMonth() : d.getUTCMonth() - (d.getUTCMonth() % 3)
  return dayOf(Date.UTC(d.getUTCFullYear(), month, 1))
}

function nextStart(start: string, unit: Unit): string {
  if (unit === 'week') return addDays(start, 7)
  const d = new Date(at(start))
  return dayOf(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + (unit === 'month' ? 1 : 3), 1))
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function label(start: string, unit: Unit): string {
  const d = new Date(at(start))
  const month = MONTHS[d.getUTCMonth()] ?? ''
  if (unit === 'week') return `${month} ${d.getUTCDate()}`
  if (unit === 'month') return `${month} ${d.getUTCFullYear()}`
  return `Q${Math.floor(d.getUTCMonth() / 3) + 1} ${d.getUTCFullYear()}`
}

// How far past today the axis reaches either way when nothing is planned further.
const BEHIND: Record<Unit, number> = { week: 28, month: 62, quarter: 92 }
const AHEAD: Record<Unit, number> = { week: 84, month: 183, quarter: 366 }

// Whole units from a little before today, or the first day planned if earlier, to well after
// today, or the last day planned if later; then on until the axis is at least fill wide, so a
// wide window has no blank strip past the last column.
export function columns(today: string, planned: readonly string[], unit: Unit, fill = 0): Column[] {
  const days = [...planned, addDays(today, -BEHIND[unit]), addDays(today, AHEAD[unit])].sort()
  const first = days[0] ?? today
  const last = days.at(-1) ?? today
  const out: Column[] = []
  for (
    let start = startOf(first, unit);
    start <= last || out.length * WIDTH[unit] < fill;
    start = nextStart(start, unit)
  )
    out.push({
      start,
      end: addDays(nextStart(start, unit), -1),
      label: label(start, unit),
      left: out.length * WIDTH[unit],
      width: WIDTH[unit],
    })
  return out
}

// Where a day starts on the axis, in pixels; a day past the last column is at its end.
export function x(cols: readonly Column[], day: string): number {
  for (const c of cols)
    if (day <= c.end) {
      const span = daysBetween(c.start, c.end) + 1
      return c.left + (Math.max(0, daysBetween(c.start, day)) / span) * c.width
    }
  const last = cols.at(-1)
  return last === undefined ? 0 : last.left + last.width
}

// The day drawn at a point of the axis, x's way back; off either end, the first or last day.
export function dayAt(cols: readonly Column[], px: number): string {
  const first = cols[0]
  const last = cols.at(-1)
  if (first === undefined || last === undefined) return ''
  if (px < first.left) return first.start
  for (const c of cols)
    if (px < c.left + c.width) {
      const span = daysBetween(c.start, c.end) + 1
      return addDays(c.start, Math.floor(((px - c.left) / c.width) * span))
    }
  return last.end
}

// From the start of its first day to the end of its last.
export const span = (cols: readonly Column[], start: string, end: string) => {
  const left = x(cols, start)
  return { left, width: Math.max(2, x(cols, addDays(end, 1)) - left) }
}

export const overlaps = (a: { start: string; end: string }, b: { start: string; end: string }) =>
  a.start <= b.end && b.start <= a.end

// How wide a name is in px at this font size, padding included: wide (CJK) characters take
// about an em, the rest about six tenths.
export const textWidth = (name: string, font: number, padding: number): number => {
  const wide = name.match(/[\u1100-\uffff]/g)?.length ?? 0
  return padding + wide * font + (name.length - wide) * font * 0.6
}

// Holidays too close for each to carry a name, gathered into one that says how many: one whose
// first day starts less than `room` px after the last one's last day joins it (author
// 2026-12-25: a run of holidays a day apart read as a label, a dot and a label).
export function gatherHolidays<T extends { name: string; left: number; width: number }>(
  spans: readonly T[],
  room: number,
): { name: string; left: number; width: number; members: T[] }[] {
  const groups: { left: number; right: number; members: T[] }[] = []
  for (const h of [...spans].sort((a, b) => a.left - b.left)) {
    const open = groups.at(-1)
    if (open !== undefined && h.left - open.right < room) {
      open.right = Math.max(open.right, h.left + h.width)
      open.members.push(h)
    } else groups.push({ left: h.left, right: h.left + h.width, members: [h] })
  }
  return groups.map((g) => ({
    name: g.members.length === 1 ? (g.members[0]?.name ?? '') : `${g.members.length} holidays`,
    left: g.left,
    width: g.right - g.left,
    members: g.members,
  }))
}

// Where each holiday's name goes above the axis, in time order: centred on its days, as wide
// as the days or the name, whichever is wider, kept inside the axis and short of where the
// next holiday's days start, so names never run into each other. A name cut short there ends
// in an ellipsis; one left less than MIN px gets no label, and the roadmap shows a dot to hover.
export function placeNames<T extends { name: string; left: number; width: number }>(
  spans: readonly T[],
  axis: number,
  font: number,
  padding: number,
): (T & { label?: { left: number; width: number } })[] {
  const GAP = 4
  const MIN = 24
  const sorted = [...spans].sort((a, b) => a.left - b.left)
  const placed = new Map<T, { left: number; width: number }>()
  let lo = 0
  sorted.forEach((h, i) => {
    const next = sorted[i + 1]
    const hi = Math.max(next === undefined ? axis : next.left - GAP, h.left + h.width)
    const want = Math.max(h.width, textWidth(h.name, font, padding))
    const left = Math.max(lo, Math.min(h.left + h.width / 2 - want / 2, hi - want))
    const width = Math.min(want, hi - left)
    if (width >= MIN) {
      placed.set(h, { left, width })
      lo = left + width + GAP
    } else lo = Math.max(lo, h.left + h.width + GAP)
  })
  return spans.map((h) => {
    const label = placed.get(h)
    return label === undefined ? h : { ...h, label }
  })
}

// Holidays left a dot, with the dots closer than one dot's width to the one before them merged
// into one, which names them all on hover (author 2026-12-25: two touching dots read as a blob).
export function groupDots<T extends { left: number; width: number }>(
  spans: readonly T[],
  size: number,
): { middle: number; members: T[] }[] {
  const groups: { first: number; last: number; members: T[] }[] = []
  for (const h of [...spans].sort((a, b) => a.left - b.left)) {
    const middle = h.left + h.width / 2
    const open = groups.at(-1)
    if (open !== undefined && middle - open.last < size + 2) {
      open.last = middle
      open.members.push(h)
    } else groups.push({ first: middle, last: middle, members: [h] })
  }
  return groups.map((g) => ({ middle: (g.first + g.last) / 2, members: g.members }))
}
