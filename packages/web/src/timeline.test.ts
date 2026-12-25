import { describe, expect, it } from 'vite-plus/test'
import { columns, dayAt, fits, span, startOf, x } from './timeline'

describe('the roadmap axis (D208)', () => {
  it('starts weeks on Monday, months on the 1st and quarters on their first month', () => {
    expect(startOf('2026-12-25', 'week')).toBe('2026-12-21')
    expect(startOf('2026-12-21', 'week')).toBe('2026-12-21')
    expect(startOf('2026-12-27', 'week')).toBe('2026-12-21')
    expect(startOf('2026-12-25', 'month')).toBe('2026-12-01')
    expect(startOf('2026-11-30', 'quarter')).toBe('2026-10-01')
  })

  it('covers a little before today to well after, widened to whatever is planned', () => {
    const weeks = columns('2026-12-25', [], 'week')
    expect(weeks[0]).toMatchObject({ start: '2026-11-23', end: '2026-11-29', label: 'Nov 23' })
    expect((weeks.at(-1)?.end ?? '') >= '2027-03-19').toBe(true)
    expect(weeks.every((c, i) => c.left === i * 64)).toBe(true)
    const months = columns('2026-12-25', ['2026-06-10', '2028-01-02'], 'month')
    expect(months[0]).toMatchObject({ start: '2026-06-01', end: '2026-06-30', label: 'Jun 2026' })
    expect(months.at(-1)).toMatchObject({ start: '2028-01-01', end: '2028-01-31' })
    expect(columns('2026-12-25', [], 'quarter')[0]?.label).toBe('Q3 2026')
    // A wide window gets more weeks, never a blank strip.
    const wide = columns('2026-12-25', [], 'week', 3000)
    expect(wide.length).toBe(Math.ceil(3000 / 64))
    expect(wide.length).toBeGreaterThan(weeks.length)
  })

  it('places a day by where it falls in its column, a phase from its first day to past its last', () => {
    const weeks = columns('2026-12-25', [], 'week')
    const monday = weeks.find((c) => c.start === '2026-12-21')!
    expect(x(weeks, '2026-12-21')).toBe(monday.left)
    expect(span(weeks, '2026-12-21', '2027-01-03')).toEqual({ left: monday.left, width: 128 })
    const months = columns('2026-12-25', [], 'month')
    const feb = months.find((c) => c.start === '2027-02-01')!
    expect(x(months, '2027-02-15')).toBe(feb.left + feb.width / 2)
  })

  it('reads a day back off a point, the first or last day off either end', () => {
    const weeks = columns('2026-12-25', [], 'week')
    for (const day of ['2026-12-21', '2026-12-25', '2027-01-03'])
      expect(dayAt(weeks, x(weeks, day) + 1)).toBe(day)
    expect(dayAt(weeks, -50)).toBe(weeks[0]?.start)
    expect(dayAt(weeks, 1e6)).toBe(weeks.at(-1)?.end)
  })
})

describe('fits', () => {
  it('counts a wide character as an em and the rest as six tenths', () => {
    // 12 + 2 * 12
    expect(fits('春節', 36, 12, 12)).toBe(true)
    expect(fits('春節', 35, 12, 12)).toBe(false)
    // 12 + 3 * 7.2
    expect(fits('Dev', 34, 12, 12)).toBe(true)
    expect(fits('Research', 40, 12, 12)).toBe(false)
  })
})
