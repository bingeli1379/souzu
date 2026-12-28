import { expect, it } from 'vite-plus/test'
import { workingDaysSince } from './status-history'

// Local times, as the days counted are the engine's own. 2026-12-25 is a Friday.
const at = (day: number, hour = 12) => new Date(2026, 11, day, hour)

it('counts the working days begun since, without weekends and holidays (D219)', () => {
  expect(workingDaysSince(at(25), at(25, 23), [])).toBe(0)
  expect(workingDaysSince(at(25), at(27), [])).toBe(0)
  expect(workingDaysSince(at(25, 23), at(28, 0), [])).toBe(1)
  expect(workingDaysSince(at(21), at(28), [])).toBe(5)
  const christmas = { name: 'Christmas', start: '2026-12-24', end: '2026-12-25' }
  expect(workingDaysSince(at(21), at(28), [christmas])).toBe(3)
  // A tracker's clock can run ahead of ours.
  expect(workingDaysSince(at(28), at(25), [])).toBe(0)
})
