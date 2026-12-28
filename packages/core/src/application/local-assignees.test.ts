import { describe, expect, it } from 'vite-plus/test'
import type { Account } from '../domain/account'
import type { Board } from '../domain/board'
import type { Kind, WorkUnit } from '../domain/work-unit'
import { storeStub } from '../testing/store-stub'
import { trackerStub } from '../testing/tracker-stub'
import { InvalidInput } from './invalid-input'
import { withLocalAssignees } from './local-assignees'
import { NotFound } from './not-found'

const account = (userId: string, more: Partial<Account> = {}): Account => ({
  userId,
  username: userId,
  displayName: userId.toUpperCase(),
  access: 'member',
  disabled: false,
  createdAt: '',
  ...more,
})

const unit = (ref: string, parent?: string): WorkUnit => ({
  ref,
  kind: parent === undefined ? 'item' : 'task',
  ...(parent === undefined ? {} : { parent }),
  title: ref,
  body: '',
  status: 'to-do',
  labels: [],
  version: '1',
})

function setup() {
  const units = [unit('X-1'), unit('X-2'), unit('X-3', 'X-1')]
  const accounts = [
    account('eli', { access: 'admin' }),
    account('amy'),
    account('bo'),
    account('cat', { disabled: true }),
  ]
  const board: Board = { id: 'main', name: 'Main' }
  const assigned = new Map<string, string>()
  const store = storeStub({
    listAccounts: async () => accounts,
    itemAssignees: async (refs) =>
      Object.fromEntries(
        refs.flatMap((r) => (assigned.has(r) ? [[r, assigned.get(r) ?? '']] : [])),
      ),
    setItemAssignee: async (ref, userId) => {
      if (userId === undefined) assigned.delete(ref)
      else assigned.set(ref, userId)
    },
  })
  const find = (ref: string): WorkUnit => {
    const u = units.find((x) => x.ref === ref)
    if (u === undefined) throw new NotFound(ref)
    return u
  }
  const raw = trackerStub({
    list: async (kind: Kind) => units.filter((u) => u.kind === kind),
    get: async (ref) => find(ref),
    transition: async (ref, _from, to) => ({ ...find(ref), status: to }),
    deleteItem: async () => {},
  })
  return { tracker: withLocalAssignees(raw, store, () => board), accounts, board, assigned }
}

describe('a local board with assignees (D218)', () => {
  it('puts who it is assigned to on every item handed back, until nobody is', async () => {
    const { tracker } = setup()
    const amy = { assignee: 'amy', assigneeName: 'AMY' }
    expect(await tracker.assign!('X-1', 'amy')).toMatchObject(amy)
    expect(await tracker.get('X-1')).toMatchObject(amy)
    expect(await tracker.transition('X-1', 'to-do', 'done')).toMatchObject(amy)
    expect((await tracker.list('item', ['to-do'])).map((i) => i.assignee)).toEqual([
      'amy',
      undefined,
    ])
    expect((await tracker.assign!('X-1', undefined)).assignee).toBeUndefined()
    expect((await tracker.get('X-1')).assignee).toBeUndefined()
    // Whose the item is never narrows what the engine takes.
    expect(tracker.assignee).toBeUndefined()
  })

  it('offers the accounts that see the board now, and refuses anyone else', async () => {
    const { tracker, board } = setup()
    const ids = async () => (await tracker.people!()).map((p) => p.id)
    expect(await ids()).toEqual(['eli', 'amy', 'bo'])
    board.people = ['amy']
    expect(await ids()).toEqual(['eli', 'amy'])
    await expect(tracker.assign!('X-1', 'bo')).rejects.toBeInstanceOf(InvalidInput)
    await expect(tracker.assign!('X-1', 'cat')).rejects.toBeInstanceOf(InvalidInput)
    await expect(tracker.assign!('X-3', 'amy')).rejects.toBeInstanceOf(NotFound)
  })

  it('still names someone since disabled, and shows nobody once the account is deleted', async () => {
    const { tracker, accounts } = setup()
    await tracker.assign!('X-1', 'amy')
    accounts[1] = account('amy', { disabled: true })
    expect((await tracker.get('X-1')).assigneeName).toBe('AMY')
    accounts.splice(1, 1)
    expect((await tracker.get('X-1')).assignee).toBeUndefined()
  })

  it('forgets who a deleted item was assigned to', async () => {
    const { tracker, assigned } = setup()
    await tracker.assign!('X-1', 'amy')
    await tracker.deleteItem('X-1')
    expect(assigned.size).toBe(0)
  })
})
