import { expect, it } from 'vite-plus/test'
import type { Kind, WorkUnit } from '../domain/work-unit'
import { storeStub } from '../testing/store-stub'
import { trackerStub } from '../testing/tracker-stub'
import { EditConflict } from './edit-conflict'
import { InvalidInput } from './invalid-input'
import { CRITERIA, withLocalCriteria } from './local-criteria'

function setup() {
  const unit = (ref: string, kind: Kind): WorkUnit => ({
    ref,
    kind,
    title: ref,
    body: 'body',
    status: 'to-do',
    labels: [],
    version: '1',
  })
  const units = new Map([unit('X-1', 'item'), unit('X-2', 'task')].map((u) => [u.ref, u]))
  const find = (ref: string) => units.get(ref) as WorkUnit
  const kept = new Map<string, string>()
  const writes: unknown[] = []
  const store = storeStub({
    itemCriteria: async (refs) =>
      Object.fromEntries(refs.flatMap((r) => (kept.has(r) ? [[r, kept.get(r) ?? '']] : []))),
    setItemCriteria: async (ref, text) => {
      if (text === undefined) kept.delete(ref)
      else kept.set(ref, text)
    },
  })
  const raw = trackerStub({
    list: async () => [...units.values()],
    get: async (ref) => find(ref),
    updateItem: async (ref, version, patch) => {
      writes.push(patch)
      const before = find(ref)
      if (before.version !== version) throw new EditConflict(before)
      const { title = before.title } = patch
      units.set(ref, { ...before, title, version: `${Number(version) + 1}` })
      return find(ref)
    },
    deleteItem: async (ref) => void units.delete(ref),
  })
  return { tracker: withLocalCriteria(raw, store), kept, writes }
}
const write = (text: string) => ({ sections: { [CRITERIA.id]: text } })

it('gives every item criteria to fill in, and tasks none (D232)', async () => {
  const { tracker, kept, writes } = setup()
  const [item, task] = await tracker.list('item', [])
  expect(item?.sections).toEqual([{ ...CRITERIA, body: '' }])
  expect(task?.sections).toBeUndefined()
  const written = await tracker.updateItem('X-1', item?.version ?? '', write('- fast'))
  expect(written.sections).toEqual([{ ...CRITERIA, body: '- fast' }])
  // The tracker itself was not asked to change anything.
  expect(writes).toEqual([])
  const cleared = await tracker.updateItem('X-1', written.version, write(' \n'))
  expect(cleared.sections?.[0]?.body).toBe('')
  expect(kept.size).toBe(0)
})

it('refuses an edit begun before the criteria changed, and writes none of it', async () => {
  const { tracker, writes } = setup()
  const before = await tracker.get('X-1')
  const theirs = await tracker.updateItem('X-1', before.version, write('- theirs'))
  const late = { title: 'Mine', ...write('- mine') }
  const refused = await tracker.updateItem('X-1', before.version, late).catch((e: unknown) => e)
  expect(refused).toBeInstanceOf(EditConflict)
  expect((refused as EditConflict).current.sections?.[0]?.body).toBe('- theirs')
  expect(writes).toEqual([])
  const merged = await tracker.updateItem('X-1', theirs.version, late)
  expect(merged).toMatchObject({ title: 'Mine', sections: [{ body: '- mine' }] })
})

it('refuses a section there is none of, and drops the criteria with the item', async () => {
  const { tracker, kept } = setup()
  const { version } = await tracker.get('X-1')
  await expect(
    tracker.updateItem('X-1', version, { title: 'New', sections: { notes: 'x' } }),
  ).rejects.toThrow(InvalidInput)
  expect((await tracker.get('X-1')).title).toBe('X-1')
  await tracker.updateItem('X-1', version, write('- fast'))
  await tracker.deleteItem('X-1')
  expect(kept.size).toBe(0)
})
