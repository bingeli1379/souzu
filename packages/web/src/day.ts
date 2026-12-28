import { CalendarDate, type DateValue } from '@internationalized/date'

// A day is kept as 2026-12-31, empty for none; the calendar wants an object of its own.
export const toCalendar = (day: string): CalendarDate | undefined => {
  const [y, m, d] = day.split('-').map(Number)
  return y === undefined || m === undefined || d === undefined || day === ''
    ? undefined
    : new CalendarDate(y, m, d)
}
export const toDay = (date: DateValue): string =>
  new CalendarDate(date.year, date.month, date.day).toString()
