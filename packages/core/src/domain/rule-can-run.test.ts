import { expect, it } from 'vite-plus/test'
import { canRun, type Rule } from './rule'

it('a rule leaves alone an item that could not go where it sends it (D225)', () => {
  const rule = {
    watch: 'to-do',
    claim: 'doing',
    outcomes: { succeeded: 'review', failed: 'blocked' },
  } as unknown as Rule
  expect(canRun(rule, {})).toBe(true)
  expect(canRun(rule, { lacks: ['elsewhere'] })).toBe(true)
  expect(canRun(rule, { lacks: ['review'] })).toBe(false)
  expect(canRun(rule, { lacks: ['doing'] })).toBe(false)
})
