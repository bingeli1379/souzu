import { describe, expect, it } from 'vite-plus/test'
import { matchStatuses, shareStatuses } from './match-statuses'

describe('matching a flow to a tracker by name (D224)', () => {
  it('goes by name or id in any case, and by the name before translation', () => {
    const held = [
      { key: '1', name: '待辦事項', aliases: ['To Do'] },
      { key: '2', name: '進行中' },
      { key: '3', name: '進行中', aliases: ['In Progress'] },
      { key: '4', name: 'READY TO SPLIT' },
      { key: '5', name: '審核' },
    ]
    expect(
      matchStatuses(
        [
          { id: 'to-do', name: '待辦' },
          { id: 'in-progress', name: 'In Progress' },
          { id: 'ready-to-split', name: 'Ready to Split' },
          { id: 'review', name: '審核' },
          { id: 'blocked', name: 'Blocked' },
        ],
        held,
      ),
    ).toEqual({ 'to-do': '1', 'in-progress': '3', 'ready-to-split': '4', review: '5' })
  })

  it('puts the rest with the one before them, those ahead of the first with it', () => {
    expect(shareStatuses(['a', 'b', 'c', 'd'], { b: '1', d: '2' })).toEqual({
      a: '1',
      b: '1',
      c: '1',
      d: '2',
    })
    expect(shareStatuses(['a'], {})).toEqual({})
  })
})
