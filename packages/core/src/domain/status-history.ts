import type { Holiday } from './roadmap'

// An item entering a status (D219). A status lasts until the next entry; the last one is
// where the item is now.
export interface StatusChange {
  status: string
  at: string
}

export const dayOf = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export const isWorking = (day: Date, holidays: readonly Holiday[]): boolean => {
  const name = dayOf(day)
  return (
    day.getDay() !== 0 &&
    day.getDay() !== 6 &&
    !holidays.some((h) => h.start <= name && name <= h.end)
  )
}

// How many working days have begun since `from`: every day after its own, up to and with
// today, that is no weekend and no holiday. In on Friday, Monday is 1. Days are the engine's
// own, by its time zone.
export function workingDaysSince(from: Date, now: Date, holidays: readonly Holiday[]): number {
  const day = new Date(from.getFullYear(), from.getMonth(), from.getDate())
  let count = 0
  for (;;) {
    day.setDate(day.getDate() + 1)
    if (day > now) return count
    if (isWorking(day, holidays)) count++
  }
}

// How long from one moment to another, in days of 24 hours, leaving out the hours of weekends
// and holidays (D231). Days are the engine's own, by its time zone.
export function workingDaysBetween(from: Date, to: Date, holidays: readonly Holiday[]): number {
  let ms = 0
  let start = from
  while (start < to) {
    const next = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1)
    const end = next < to ? next : to
    if (isWorking(start, holidays)) ms += end.getTime() - start.getTime()
    start = next
  }
  return ms / 86_400_000
}
