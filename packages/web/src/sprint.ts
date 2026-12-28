// A sprint as the API gives it (D201).
export interface Sprint {
  id: string
  name: string
  goal: string
  state: 'future' | 'active' | 'closed'
  startDate?: string
  endDate?: string
  // The board itself on a local board without sprints, against its backlog.
  board?: true
}

const DAY_MS = 86_400_000
const pad = (n: number): string => String(n).padStart(2, '0')

// The local day of a time, as a date input holds it; empty when there is none.
export function dayOf(iso: string | undefined): string {
  if (iso === undefined) return ''
  const d = new Date(iso)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

// The last day of a sprint that starts on day and runs weeks: the day before the same weekday.
export function lastDay(day: string, weeks: number): string {
  const [y = 0, m = 1, d = 1] = day.split('-').map(Number)
  return dayOf(new Date(y, m - 1, d + weeks * 7 - 1).toISOString())
}

// The day after day, where the next sprint starts.
export function dayAfter(day: string): string {
  const [y = 0, m = 1, d = 1] = day.split('-').map(Number)
  return dayOf(new Date(y, m - 1, d + 1).toISOString())
}

// The days picked, as times: the start at the beginning of its day, the end at its close.
// A day left blank is left out, so the sprint keeps what it had.
export function sprintDates(start: string, end: string): { startDate?: string; endDate?: string } {
  const at = (day: string, endOfDay: boolean) => {
    const [y = 0, m = 1, d = 1] = day.split('-').map(Number)
    return (endOfDay ? new Date(y, m - 1, d, 23, 59, 59) : new Date(y, m - 1, d)).toISOString()
  }
  return {
    ...(start === '' ? {} : { startDate: at(start, false) }),
    ...(end === '' ? {} : { endDate: at(end, true) }),
  }
}

// How the time left reads on the board: days to go, the last one, or how long it ran over.
// Counted in calendar days, not spans of 24 hours: a sprint closing at 23:59 ended yesterday
// for the whole of the next day.
export function timeLeft(endDate: string | undefined, now: Date): { text: string; over: boolean } {
  if (endDate === undefined) return { text: 'No end date', over: false }
  const end = new Date(endDate)
  const dayNumber = (t: Date) => Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) / DAY_MS
  const days = dayNumber(end) - dayNumber(now)
  if (end.getTime() > now.getTime())
    return days > 0
      ? { text: `${days + 1} days left`, over: false }
      : { text: 'Ends today', over: false }
  if (days === 0) return { text: 'Ended today', over: true }
  if (days === -1) return { text: 'Ended yesterday', over: true }
  return { text: `Ended ${-days} days ago`, over: true }
}

// What a sprint's completion did with the unfinished items, for the toast.
export function carriedText({ moved, into }: { moved: string[]; into?: string }): string {
  if (moved.length === 0) return 'Every item in it was done.'
  const items = `${moved.length} unfinished ${moved.length === 1 ? 'item' : 'items'}`
  return `${items} went to ${into ?? 'the backlog'}.`
}
