import type { StatusChange } from '@souzu/core'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

// How long an item has been in each status (D219), every stay added up, in the order it first
// entered them. The last entry is where it is now, still counting.
export function timeInStatus(
  history: readonly StatusChange[],
  now: Date,
): { status: string; ms: number; current: boolean }[] {
  const spent = new Map<string, number>()
  history.forEach((h, i) => {
    const until = history[i + 1]?.at
    const ms = (until === undefined ? now.getTime() : Date.parse(until)) - Date.parse(h.at)
    spent.set(h.status, (spent.get(h.status) ?? 0) + Math.max(0, ms))
  })
  const last = history.at(-1)?.status
  return [...spent].map(([status, ms]) => ({ status, ms, current: status === last }))
}

// The two largest units at most: 2d 4h, 3h 10m, 5m.
export function durationText(ms: number): string {
  if (ms < MINUTE) return '<1m'
  const [d, h, m] = [
    Math.floor(ms / DAY),
    Math.floor((ms % DAY) / HOUR),
    Math.floor((ms % HOUR) / MINUTE),
  ]
  const parts = d > 0 ? [`${d}d`, h > 0 && `${h}h`] : [h > 0 && `${h}h`, m > 0 && `${m}m`]
  return parts.filter((p) => p !== false).join(' ')
}

// A time as a datetime-local input holds it: this browser's own zone, to the minute.
export function localInput(iso: string): string {
  const d = new Date(iso)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
