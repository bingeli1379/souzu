import { describe, expect, it } from 'vite-plus/test'
import {
  columns,
  dayAt,
  gatherHolidays,
  groupDots,
  placeNames,
  span,
  startOf,
  textWidth,
  x,
} from './timeline'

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

describe('holiday names above the axis', () => {
  it('counts a wide character as an em and the rest as six tenths', () => {
    expect(textWidth('春節', 12, 12)).toBe(36)
    expect(textWidth('Dev', 12, 12)).toBeCloseTo(33.6)
  })

  it('centres a name on its days, wider than them when it has to, inside the axis', () => {
    const [wide, narrow, edge] = placeNames(
      [
        { name: '春節', left: 100, width: 60 },
        { name: '元旦', left: 300, width: 3 },
        { name: '清明', left: 0, width: 3 },
      ],
      400,
      10,
      8,
    )
    expect(wide?.label).toEqual({ left: 100, width: 60 })
    // 28px for two wide characters and the padding, centred on 301.5.
    expect(narrow?.label).toEqual({ left: 287.5, width: 28 })
    expect(edge?.label).toEqual({ left: 0, width: 28 })
  })

  it('stops a name short of the next holiday, and leaves a dot only where no name fits', () => {
    const [long, close, squeezed, last] = placeNames(
      [
        { name: 'A long holiday name', left: 100, width: 3 },
        { name: '清明', left: 140, width: 3 },
        { name: '兒童節', left: 147, width: 3 },
        { name: '端午', left: 151, width: 3 },
      ],
      400,
      10,
      8,
    )
    // Slid left rather than cut, to end before 清明's day (140, less the gap).
    expect(long?.label).toEqual({ left: 14, width: 122 })
    // 清明 and 兒童節 are a few px apart, too little for a name: dots.
    expect(close?.label).toBeUndefined()
    expect(squeezed?.label).toBeUndefined()
    expect(last?.label).toEqual({ left: 154, width: 28 })
  })

  it('cuts a name short where it cannot slide clear of the next one', () => {
    const [first, second] = placeNames(
      [
        { name: 'A long holiday name', left: 0, width: 3 },
        { name: '清明', left: 60, width: 3 },
      ],
      400,
      10,
      8,
    )
    expect(first?.label).toEqual({ left: 0, width: 56 })
    expect(second?.label).toEqual({ left: 60, width: 28 })
  })

  it('merges dots that touch into one that names them all', () => {
    const groups = groupDots(
      [
        { name: 'a', left: 100, width: 3 },
        { name: 'b', left: 104, width: 3 },
        { name: 'c', left: 108, width: 3 },
        { name: 'd', left: 200, width: 3 },
      ],
      8,
    )
    expect(groups.map((g) => [g.middle, g.members.map((m) => m.name)])).toEqual([
      [105.5, ['a', 'b', 'c']],
      [201.5, ['d']],
    ])
  })

  it('gathers holidays too close to name each into one that says how many', () => {
    const gathered = gatherHolidays(
      [
        { name: '補班日', left: 100, width: 13 },
        { name: '和平紀念日', left: 113, width: 13 },
        { name: '連假收假', left: 126, width: 13 },
        { name: '清明', left: 300, width: 26 },
      ],
      24,
    )
    expect(gathered.map((g) => [g.name, g.left, g.width, g.members.length])).toEqual([
      ['3 holidays', 100, 39, 3],
      ['清明', 300, 26, 1],
    ])
  })
})
