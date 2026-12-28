import type { Holiday } from './roadmap'

// An item entering a status (D219). A status lasts until the next entry; the last one is
// where the item is now.
export interface StatusChange {
  status: string
  at: string
}

const dayOf = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

// How many working days have begun since `from`: every day after its own, up to and with
// today, that is no weekend and no holiday. In on Friday, Monday is 1. Days are the engine's
// own, by its time zone.
export function workingDaysSince(from: Date, now: Date, holidays: readonly Holiday[]): number {
  const day = new Date(from.getFullYear(), from.getMonth(), from.getDate())
  let count = 0
  for (;;) {
    day.setDate(day.getDate() + 1)
    if (day > now) return count
    const name = dayOf(day)
    if (day.getDay() === 0 || day.getDay() === 6) continue
    if (holidays.some((h) => h.start <= name && name <= h.end)) continue
    count++
  }
}
