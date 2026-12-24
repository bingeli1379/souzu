import { describe, expect, it } from 'vite-plus/test'
import { dayAfter, dayOf, lastDay, sprintDates, timeLeft } from './sprint'

describe('sprint dates on the page (D201)', () => {
  it('a day picked starts at its beginning and ends at its close, and reads back as the same day', () => {
    const { startDate, endDate } = sprintDates('2027-01-04', '2027-01-15')
    expect(dayOf(startDate)).toBe('2027-01-04')
    expect(dayOf(endDate)).toBe('2027-01-15')
    expect(new Date(endDate ?? '').getHours()).toBe(23)
    expect(sprintDates('', '')).toEqual({})
  })

  it('tells the days left, the last day, and how long it ran over', () => {
    const now = new Date('2027-01-10T12:00:00Z')
    expect(timeLeft('2027-01-15T12:00:00Z', now)).toEqual({ text: '5 days left', over: false })
    expect(timeLeft('2027-01-10T20:00:00Z', now)).toEqual({ text: 'Ends today', over: false })
    expect(timeLeft('2027-01-10T08:00:00Z', now)).toEqual({ text: 'Ended today', over: true })
    expect(timeLeft('2027-01-07T12:00:00Z', now)).toEqual({ text: 'Ended 3 days ago', over: true })
  })

  it('a sprint of whole weeks ends the day before the weekday it started on, across months', () => {
    expect(lastDay('2026-12-28', 1)).toBe('2027-01-03')
    expect(lastDay('2026-12-28', 2)).toBe('2027-01-10')
    expect(dayAfter('2026-12-31')).toBe('2027-01-01')
  })
})
