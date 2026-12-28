import { describe, expect, it } from 'vite-plus/test'
import { sprintDates, sprintDays, sprintDaysAfter, upcoming, type Sprint } from './sprint'

// 2026-12-28 is a Monday.
const NEW_YEAR = { name: 'New Year', start: '2027-01-01', end: '2027-01-01' }

describe('the days a sprint is offered (D234)', () => {
  it('ends on the Friday of its last week, whichever day it starts', () => {
    expect(sprintDays('2026-12-28', 1, []).end).toBe('2027-01-01')
    expect(sprintDays('2026-12-30', 1, []).end).toBe('2027-01-01')
    expect(sprintDays('2026-12-30', 2, []).end).toBe('2027-01-08')
  })

  it('ends on the working day before when that Friday is a holiday', () => {
    expect(sprintDays('2026-12-28', 1, [NEW_YEAR]).end).toBe('2026-12-31')
    const week = { name: 'Off', start: '2026-12-29', end: '2027-01-01' }
    expect(sprintDays('2026-12-28', 1, [week]).end).toBe('2026-12-28')
  })

  it('counts from the week after when begun on a Friday or a weekend', () => {
    for (const day of ['2027-01-01', '2027-01-02', '2027-01-03'])
      expect(sprintDays(day, 1, []).end).toBe('2027-01-08')
  })

  it('follows another from the next working day', () => {
    expect(sprintDaysAfter('2027-01-01', 1, [])).toEqual({ start: '2027-01-04', end: '2027-01-08' })
    expect(sprintDaysAfter('2026-12-31', 1, [NEW_YEAR]).start).toBe('2027-01-04')
  })

  it('makes times of days: the start at its beginning, the end at its close, a blank left out', () => {
    const { startDate, endDate } = sprintDates('2027-01-04', '2027-01-15')
    expect(new Date(startDate ?? '')).toEqual(new Date(2027, 0, 4))
    expect(new Date(endDate ?? '')).toEqual(new Date(2027, 0, 15, 23, 59, 59))
    expect(sprintDates('', '')).toEqual({})
  })
})

it('comes up next by when it starts, and only while none is under way (D234)', () => {
  const sprint = (id: string, state: Sprint['state'], startDate?: string): Sprint => ({
    id,
    name: id,
    goal: '',
    state,
    ...(startDate === undefined ? {} : { startDate }),
  })
  const planned = [sprint('undated', 'future'), sprint('b', 'future', '2027-01-11')]
  expect(upcoming([...planned, sprint('a', 'future', '2027-01-04')])?.id).toBe('a')
  expect(upcoming([...planned, sprint('now', 'active')])).toBeUndefined()
  expect(upcoming([{ ...sprint('board', 'active'), board: true }])).toBeUndefined()
  expect(upcoming([])).toBeUndefined()
})
