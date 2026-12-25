import { describe, expect, it } from 'vite-plus/test'
import type { Account } from '../../domain/account'
import { storeStub } from '../../testing/store-stub'
import { trackerStub } from '../../testing/tracker-stub'
import { Forbidden } from '../forbidden'
import { InvalidInput } from '../invalid-input'
import { createEpic, deleteEpic, renameEpic } from './epics'

const person = (access: Account['access']): Account =>
  ({ userId: access, username: access, access }) as Account

describe('making epics (D207)', () => {
  const tracker = trackerStub({
    createEpic: (title) => Promise.resolve({ ref: 'EPIC-1', title }),
    renameEpic: (ref, title) => Promise.resolve({ ref, title }),
    deleteEpic: () => Promise.resolve(),
  })

  it('is an admin or a maintainer', async () => {
    expect(await createEpic(tracker, person('maintainer'), 'Billing')).toEqual({
      ref: 'EPIC-1',
      title: 'Billing',
    })
    expect((await renameEpic(tracker, person('admin'), 'EPIC-1', 'Pay')).title).toBe('Pay')
    const forgot: string[] = []
    const store = storeStub({ forgetEpic: async (ref) => void forgot.push(ref) })
    await deleteEpic({ tracker, store }, person('admin'), 'EPIC-1')
    expect(forgot).toEqual(['EPIC-1'])
    await expect(createEpic(tracker, person('member'), 'x')).rejects.toBeInstanceOf(Forbidden)
    await expect(renameEpic(tracker, person('member'), 'EPIC-1', 'x')).rejects.toBeInstanceOf(
      Forbidden,
    )
    await expect(deleteEpic({ tracker, store }, person('member'), 'EPIC-1')).rejects.toBeInstanceOf(
      Forbidden,
    )
  })

  it('is refused where the tracker keeps its own epics', async () => {
    await expect(createEpic(trackerStub({}), person('admin'), 'x')).rejects.toBeInstanceOf(
      InvalidInput,
    )
  })
})
