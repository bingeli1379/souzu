import { describe, expect, it } from 'vite-plus/test'
import type { WorkUnit } from '../../domain/work-unit'
import { trackerStub } from '../../testing/tracker-stub'
import { InvalidInput } from '../invalid-input'
import type { NewComment } from '../ports/tracker'
import { setEpic } from './set-epic'

const unit = (epic?: WorkUnit['epic']): WorkUnit => ({
  ref: 'X-1',
  kind: 'item',
  title: 't',
  body: '',
  status: 'todo',
  labels: [],
  version: '1',
  ...(epic ? { epic } : {}),
})

describe('setEpic (D184)', () => {
  it('moves the item under an epic or out of it, logging each', async () => {
    const logged: NewComment[] = []
    const calls: (string | undefined)[] = []
    const tracker = trackerStub({
      setEpic: (_ref, epic) => (
        calls.push(epic),
        Promise.resolve(unit(epic ? { ref: epic, title: 'Finance Module' } : undefined))
      ),
      addComment: (c) => (logged.push(c), Promise.resolve({ id: 'c' } as never)),
    })
    expect((await setEpic(tracker, 'X-1', 'X-8')).epic?.ref).toBe('X-8')
    await setEpic(tracker, 'X-1', undefined)
    expect(calls).toEqual(['X-8', undefined])
    expect(logged.map((c) => c.body)).toEqual([
      'Put under the epic Finance Module.',
      'Taken out of its epic.',
    ])
  })

  it('refuses on a tracker without epics', async () => {
    await expect(setEpic(trackerStub({}), 'X-1', 'X-8')).rejects.toBeInstanceOf(InvalidInput)
  })
})
