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

  it('counts calendar days: the days left, the last day, and how long it ran over', () => {
    // Local times, so the days are the same wherever the test runs.
    const now = new Date(2027, 0, 10, 12).toISOString()
    const at = (d: number, h: number) => new Date(2027, 0, d, h).toISOString()
    const left = (end: string) => timeLeft(end, new Date(now))
    expect(left(at(15, 23))).toEqual({ text: '6 days left', over: false })
    expect(left(at(11, 1))).toEqual({ text: '2 days left', over: false })
    expect(left(at(10, 20))).toEqual({ text: 'Ends today', over: false })
    // Jira's sprints can end in the middle of a day.
    expect(left(at(10, 8))).toEqual({ text: 'Ended today', over: true })
    // Past its close by less than a day, it still ended the day before.
    expect(left(at(9, 23))).toEqual({ text: 'Ended yesterday', over: true })
    expect(left(at(7, 12))).toEqual({ text: 'Ended 3 days ago', over: true })
  })

  it('a sprint of whole weeks ends the day before the weekday it started on, across months', () => {
    expect(lastDay('2026-12-28', 1)).toBe('2027-01-03')
    expect(lastDay('2026-12-28', 2)).toBe('2027-01-10')
    expect(dayAfter('2026-12-31')).toBe('2027-01-01')
  })
})
