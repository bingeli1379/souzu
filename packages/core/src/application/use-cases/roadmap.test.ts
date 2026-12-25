import { describe, expect, it } from 'vite-plus/test'
import type { Account } from '../../domain/account'
import { DEFAULT_ROADMAP, type EpicPlacement, type Phase } from '../../domain/roadmap'
import { storeStub } from '../../testing/store-stub'
import { trackerStub } from '../../testing/tracker-stub'
import { Forbidden } from '../forbidden'
import { InvalidInput } from '../invalid-input'
import { NotFound } from '../not-found'
import type { SettingsVersion } from '../ports/store'
import { SettingsConflict } from '../settings-conflict'
import {
  addPhase,
  createCategory,
  deleteCategory,
  moveCategory,
  deletePhase,
  epicItems,
  parseRoadmapSettings,
  placeEpic,
  readRoadmap,
  renameCategory,
  saveRoadmapSettings,
  updatePhase,
} from './roadmap'

const person = (access: Account['access']): Account =>
  ({ userId: access, username: access, displayName: access, access }) as Account
const admin = person('admin')

// A tracker with three epics, and a store keeping the roadmap's settings, phases and
// placements.
function setup() {
  const phases: Phase[] = []
  const placements: EpicPlacement[] = []
  const saved: SettingsVersion[] = []
  const store = storeStub({
    roadmapPhases: async () => phases.map((p) => ({ ...p })),
    savePhase: async (p) => {
      const at = phases.findIndex((x) => x.id === p.id)
      if (at === -1) phases.push(p)
      else phases[at] = p
    },
    deletePhase: async (id) =>
      void phases.splice(
        phases.findIndex((p) => p.id === id),
        1,
      ),
    epicPlacements: async () => placements.map((p) => ({ ...p })),
    savePlacement: async (p) => {
      const at = placements.findIndex((x) => x.epic === p.epic)
      if (at === -1) placements.push(p)
      else placements[at] = p
    },
    latestSettings: async () => saved.at(-1),
    saveSettings: async (_doc, expected, value, by) => {
      if (expected !== saved.at(-1)?.version) throw new SettingsConflict('roadmap')
      const v = { version: saved.length + 1, value, savedBy: by, savedAt: '' }
      saved.push(v)
      return v
    },
  })
  const tracker = trackerStub({
    epics: async () => [
      { ref: 'E-1', title: 'Permission' },
      { ref: 'E-2', title: 'SMS' },
      { ref: 'E-3', title: 'A/B Testing' },
    ],
  })
  return { store, tracker, phases, placements, saved }
}

describe('the roadmap (D206, D208)', () => {
  it('starts on the default settings, every epic in none and without phases', async () => {
    const { store, tracker } = setup()
    expect(await readRoadmap(tracker, store)).toEqual({
      settings: DEFAULT_ROADMAP,
      epics: [
        { ref: 'E-1', title: 'Permission', phases: [] },
        { ref: 'E-2', title: 'SMS', phases: [] },
        { ref: 'E-3', title: 'A/B Testing', phases: [] },
      ],
    })
  })

  it('groups epics by category in its order, none last, and orders phases by start', async () => {
    const { store, tracker } = setup()
    const journey = await createCategory(store, admin, ' User Journey ')
    const cdp = await createCategory(store, admin, 'CDP')
    await placeEpic({ tracker, store }, admin, 'E-1', { category: cdp.id, tag: 'MVP' })
    await placeEpic({ tracker, store }, admin, 'E-2', { category: journey.id, position: 2 })
    await placeEpic({ tracker, store }, admin, 'E-3', { category: journey.id, position: 1 })
    const dev = await addPhase({ tracker, store }, admin, 'E-2', {
      type: 'dev',
      start: '2026-12-21',
      end: '2027-01-08',
    })
    await addPhase({ tracker, store }, admin, 'E-2', {
      type: 'research',
      start: '2026-12-07',
      end: '2026-12-18',
    })
    const map = await readRoadmap(tracker, store)
    expect(map.settings.categories.map((c) => c.name)).toEqual(['User Journey', 'CDP'])
    expect(map.epics.map((e) => [e.ref, e.category, e.tag])).toEqual([
      ['E-3', journey.id, undefined],
      ['E-2', journey.id, undefined],
      ['E-1', cdp.id, 'MVP'],
    ])
    expect(map.epics[1]?.phases.map((p) => p.type)).toEqual(['research', 'dev'])

    await updatePhase(store, admin, dev.id, { end: '2027-01-15', start: undefined })
    expect((await readRoadmap(tracker, store)).epics[1]?.phases[1]).toMatchObject({
      start: '2026-12-21',
      end: '2027-01-15',
    })
    await deletePhase(store, admin, dev.id)
    expect((await readRoadmap(tracker, store)).epics[1]?.phases).toHaveLength(1)

    // Moved first, a category's epics come first.
    expect((await moveCategory(store, admin, cdp.id, 0)).map((c) => c.name)).toEqual([
      'CDP',
      'User Journey',
    ])
    expect((await readRoadmap(tracker, store)).epics[0]?.ref).toBe('E-1')
    expect((await moveCategory(store, admin, cdp.id, 9)).map((c) => c.name)).toEqual([
      'User Journey',
      'CDP',
    ])
    await expect(moveCategory(store, admin, 'nope', 0)).rejects.toBeInstanceOf(NotFound)
    await expect(moveCategory(store, person('member'), cdp.id, 0)).rejects.toBeInstanceOf(Forbidden)

    // Taking the tag off, and the category away, leaves the epic in none.
    await placeEpic({ tracker, store }, admin, 'E-1', { tag: null })
    await renameCategory(store, admin, cdp.id, 'Data')
    await deleteCategory(store, admin, cdp.id)
    const last = (await readRoadmap(tracker, store)).epics.at(-1)
    expect(last).toMatchObject({ ref: 'E-1' })
    expect(last?.category).toBeUndefined()
    expect(last?.tag).toBeUndefined()
  })

  it('refuses a member, an unknown epic, type, tag or category, and a phase ending first', async () => {
    const { store, tracker } = setup()
    const deps = { tracker, store }
    const phase = { type: 'dev', start: '2026-12-21', end: '2026-12-25' }
    await expect(addPhase(deps, person('member'), 'E-1', phase)).rejects.toBeInstanceOf(Forbidden)
    await expect(createCategory(store, person('member'), 'x')).rejects.toBeInstanceOf(Forbidden)
    await expect(addPhase(deps, admin, 'E-9', phase)).rejects.toBeInstanceOf(NotFound)
    await expect(addPhase(deps, admin, 'E-1', { ...phase, type: 'qa' })).rejects.toBeInstanceOf(
      InvalidInput,
    )
    await expect(
      addPhase(deps, admin, 'E-1', { ...phase, end: '2026-12-20' }),
    ).rejects.toBeInstanceOf(InvalidInput)
    await expect(
      addPhase(deps, admin, 'E-1', { ...phase, start: '2026-02-30' }),
    ).rejects.toBeInstanceOf(InvalidInput)
    await expect(placeEpic(deps, admin, 'E-1', { tag: 'POC' })).rejects.toBeInstanceOf(InvalidInput)
    await expect(placeEpic(deps, admin, 'E-1', { category: 'nope' })).rejects.toBeInstanceOf(
      NotFound,
    )
    await expect(updatePhase(store, admin, 'nope', {})).rejects.toBeInstanceOf(NotFound)
  })

  it('saves settings checked whole, and only from the version it started on', async () => {
    const { store } = setup()
    const settings = {
      ...DEFAULT_ROADMAP,
      tags: ['MVP', 'MMP', 'MLP'],
      holidays: [{ name: 'New Year', start: '2026-12-31', end: '2027-01-02' }],
    }
    expect(await saveRoadmapSettings(store, admin, undefined, settings)).toBe(1)
    await expect(saveRoadmapSettings(store, admin, undefined, settings)).rejects.toBeInstanceOf(
      SettingsConflict,
    )
    await expect(saveRoadmapSettings(store, person('member'), 1, settings)).rejects.toBeInstanceOf(
      Forbidden,
    )
    // A type a phase still is stays.
    const { tracker } = setup()
    await addPhase({ tracker, store }, admin, 'E-1', {
      type: 'research',
      start: '2026-12-21',
      end: '2026-12-25',
    })
    await expect(
      saveRoadmapSettings(store, admin, 1, {
        ...settings,
        phaseTypes: settings.phaseTypes.filter((t) => t.id !== 'research'),
      }),
    ).rejects.toThrow('1 phase is still Research')
    for (const bad of [
      { ...settings, phaseTypes: [] },
      { ...settings, counted: 'qa' },
      { ...settings, tags: ['MVP', 'MVP'] },
      { ...settings, holidays: [{ name: 'x', start: '2027-01-02', end: '2027-01-01' }] },
      { ...settings, phaseTypes: [{ id: 'dev', name: 'Dev', colour: 'chartreuse' }] },
    ])
      expect(() => parseRoadmapSettings(bad)).toThrow(InvalidInput)
  })
})

describe('the items under an epic (D209)', () => {
  it('takes them from the board and the backlog alike, once each', async () => {
    const item = (ref: string, epic?: string) => ({
      ref,
      kind: 'item' as const,
      title: ref,
      body: '',
      status: 'to-do',
      labels: [],
      version: '1',
      ...(epic === undefined ? {} : { epic: { ref: epic, title: epic } }),
    })
    const tracker = trackerStub({
      list: async () => [item('X-1', 'E-1'), item('X-2', 'E-2')],
      plan: async () => [
        { sprint: '1', items: [item('X-1', 'E-1')] },
        { items: [item('X-3', 'E-1'), item('X-4')] },
      ],
    })
    const workflow = {
      statuses: [{ id: 'to-do', name: 'To Do', outcomes: [] }],
      roles: { entry: 'to-do', failure: 'to-do' },
    }
    expect((await epicItems(tracker, workflow, 'E-1')).map((i) => i.ref)).toEqual(['X-1', 'X-3'])
  })
})
