import { expect, it } from 'vite-plus/test'
import { durationText, localInput, timeInStatus } from './status-time'

it('adds up every stay in a status, the last one until now (D219)', () => {
  const history = [
    { status: 'to-do', at: '2026-12-28T00:00:00.000Z' },
    { status: 'in-review', at: '2026-12-28T01:00:00.000Z' },
    { status: 'to-do', at: '2026-12-28T03:00:00.000Z' },
  ]
  const now = new Date('2026-12-28T03:30:00.000Z')
  expect(timeInStatus(history, now).map((t) => [t.status, durationText(t.ms), t.current])).toEqual([
    ['to-do', '1h 30m', true],
    ['in-review', '2h', false],
  ])
  expect(timeInStatus([], now)).toEqual([])
})

it('names a length by its two largest units', () => {
  expect(durationText(20_000)).toBe('<1m')
  expect(durationText(2 * 86_400_000 + 4 * 3_600_000 + 60_000)).toBe('2d 4h')
  expect(durationText(86_400_000 + 60_000)).toBe('1d')
})

it('gives an input a time it reads back to the same minute', () => {
  const iso = '2026-12-05T01:07:00.000Z'
  expect(new Date(localInput(iso)).toISOString()).toBe(iso)
})
