import { expect, it } from 'vite-plus/test'
import { NO_EPIC, passesFilter, type CardFilter } from './card-filter'

const items = [
  { ref: 'TSK-1', title: 'Invoice email', epic: { ref: 'EPIC-1', title: 'Billing' } },
  { ref: 'TSK-2', title: 'Login page', epic: { ref: 'EPIC-2', title: 'Accounts' } },
  { ref: 'TSK-3', title: 'Email login' },
]
const places = new Map([
  ['EPIC-1', { ref: 'EPIC-1', category: 'c1', tag: 'MVP' }],
  ['EPIC-2', { ref: 'EPIC-2', category: 'c2' }],
])
const kept = (filter: CardFilter) =>
  items.filter((i) => passesFilter(i, filter, places)).map((i) => i.ref)

it('keeps the cards that match every part, and any value of a part (D220)', () => {
  expect(kept({})).toEqual(['TSK-1', 'TSK-2', 'TSK-3'])
  expect(kept({ text: ' EMAIL ', epics: [], categories: [], tags: [] })).toEqual(['TSK-1', 'TSK-3'])
  expect(kept({ text: 'login email' })).toEqual(['TSK-3'])
  expect(kept({ text: 'tsk-2' })).toEqual(['TSK-2'])
  expect(kept({ epics: ['EPIC-1', NO_EPIC] })).toEqual(['TSK-1', 'TSK-3'])
  expect(kept({ categories: ['c1', 'c2'] })).toEqual(['TSK-1', 'TSK-2'])
  expect(kept({ categories: ['c1', 'c2'], tags: ['MVP'] })).toEqual(['TSK-1'])
  expect(kept({ text: 'login', tags: ['MVP'] })).toEqual([])
})
