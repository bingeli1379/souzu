import { describe, expect, it } from 'vite-plus/test'
import type { Account } from '../../domain/account'
import {
  DEFAULT_ROADMAP,
  fitPhases,
  type EpicPlacement,
  type Phase,
  type RoadmapSettings,
} from '../../domain/roadmap'
import type { EpicPlan, EpicPlanChange } from '../../domain/work-unit'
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
  epicProgress,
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
      synced: false,
    })
  })

  it('leaves an epic nobody put in order where it is when its tag or category changes', async () => {
    const { store, tracker } = setup()
    const deps = { tracker, store }
    const refs = async () => (await readRoadmap(tracker, store)).epics.map((e) => e.ref)
    await placeEpic(deps, admin, 'E-3', { tag: 'MVP' })
    expect(await refs()).toEqual(['E-1', 'E-2', 'E-3'])
    // One in order comes before those that are not, and keeps its place.
    await placeEpic(deps, admin, 'E-2', { position: 0 })
    await placeEpic(deps, admin, 'E-2', { tag: 'MVP' })
    expect(await refs()).toEqual(['E-2', 'E-1', 'E-3'])
    const cdp = await createCategory(deps, admin, 'CDP')
    await placeEpic(deps, admin, 'E-2', { category: cdp.id })
    await placeEpic(deps, admin, 'E-1', { category: cdp.id })
    expect(await refs()).toEqual(['E-2', 'E-1', 'E-3'])
  })

  it('groups epics by category in its order, none last, and orders phases by start', async () => {
    const { store, tracker } = setup()
    const journey = await createCategory({ tracker, store }, admin, ' User Journey ')
    const cdp = await createCategory({ tracker, store }, admin, 'CDP')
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

    await updatePhase({ tracker, store }, admin, dev.id, { end: '2027-01-15', start: undefined })
    expect((await readRoadmap(tracker, store)).epics[1]?.phases[1]).toMatchObject({
      start: '2026-12-21',
      end: '2027-01-15',
    })
    await deletePhase({ tracker, store }, admin, dev.id)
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
    await renameCategory({ tracker, store }, admin, cdp.id, 'Data')
    await deleteCategory({ tracker, store }, admin, cdp.id)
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
    await expect(createCategory({ tracker, store }, person('member'), 'x')).rejects.toBeInstanceOf(
      Forbidden,
    )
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
    await expect(updatePhase({ tracker, store }, admin, 'nope', {})).rejects.toBeInstanceOf(
      NotFound,
    )
  })

  it('saves settings checked whole, and only from the version it started on', async () => {
    const { store, tracker } = setup()
    const settings = {
      ...DEFAULT_ROADMAP,
      tags: ['MVP', 'MMP', 'MLP'],
      holidays: [{ name: 'New Year', start: '2026-12-31', end: '2027-01-02' }],
    }
    expect(await saveRoadmapSettings({ tracker, store }, admin, undefined, settings)).toBe(1)
    await expect(
      saveRoadmapSettings({ tracker, store }, admin, undefined, settings),
    ).rejects.toBeInstanceOf(SettingsConflict)
    await expect(
      saveRoadmapSettings({ tracker, store }, person('member'), 1, settings),
    ).rejects.toBeInstanceOf(Forbidden)
    // A type a phase still is stays.
    await addPhase({ tracker, store }, admin, 'E-1', {
      type: 'research',
      start: '2026-12-21',
      end: '2026-12-25',
    })
    await expect(
      saveRoadmapSettings({ tracker, store }, admin, 1, {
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
      statuses: [{ id: 'to-do', name: 'To Do', colour: 'red' as const, outcomes: [] }],
      roles: { entry: 'to-do', failure: 'to-do' },
    }
    expect((await epicItems(tracker, workflow, 'E-1')).map((i) => i.ref)).toEqual(['X-1', 'X-3'])
  })

  it('counts how many of each epic’s are done, those of a closed sprint too (D221)', async () => {
    const item = (ref: string, epic: string, status: string) => ({
      ref,
      kind: 'item' as const,
      title: ref,
      body: '',
      status,
      labels: [],
      version: '1',
      epic: { ref: epic, title: epic },
    })
    const tracker = trackerStub({
      epics: async () => ['E-1', 'E-2', 'E-3'].map((ref) => ({ ref, title: ref })),
      itemsUnder: async (epics) => {
        expect(epics).toEqual(['E-1', 'E-2', 'E-3'])
        return [item('X-1', 'E-1', 'done'), item('X-2', 'E-1', 'to-do'), item('X-3', 'E-2', 'done')]
      },
    })
    const station = (id: string) => ({ id, name: id, colour: 'red' as const, outcomes: [] })
    const workflow = {
      statuses: [station('to-do'), station('done')],
      roles: { entry: 'to-do', failure: 'to-do', done: 'done' },
    }
    expect(await epicProgress(tracker, workflow)).toEqual({
      'E-1': { done: 1, total: 2 },
      'E-2': { done: 1, total: 1 },
    })
    const undone = { ...workflow, roles: { entry: 'to-do', failure: 'to-do' } }
    expect(await epicProgress(tracker, undone)).toEqual({})
  })
})

// A tracker holding its epics' spans and labels as Jira does (R4).
function planned(components = false) {
  const base = setup()
  const plans = new Map<string, EpicPlan>([
    ['E-1', { start: null, labels: ['MVP', 'cat:CDP-Fundation', 'other'], components: [] }],
    ['E-2', { start: '2027-01-04', end: '2027-01-15', labels: [], components: [] }],
    ['E-3', { start: null, labels: [], components: [] }],
  ])
  const written: { ref: string; change: EpicPlanChange }[] = []
  const made: string[] = []
  let refuse: string | undefined
  const titles = { 'E-1': 'Permission', 'E-2': 'SMS', 'E-3': 'A/B Testing' }
  const tracker = trackerStub({
    epics: async () =>
      [...plans].map(([ref, plan]) => ({
        ref,
        title: titles[ref as keyof typeof titles],
        plan: structuredClone(plan),
      })),
    async planEpic(ref, change) {
      if (refuse !== undefined) throw new Error(refuse)
      written.push({ ref, change })
      const plan = plans.get(ref)
      if (plan === undefined) throw new NotFound(ref)
      if (change.start !== undefined && 'start' in plan) plan.start = change.start
      if (change.end !== undefined) {
        if (change.end === null) delete plan.end
        else plan.end = change.end
      }
      plan.labels = [
        ...plan.labels.filter((l) => !(change.removeLabels ?? []).includes(l)),
        ...(change.addLabels ?? []),
      ]
      plan.components = [
        ...plan.components.filter((l) => !(change.removeComponents ?? []).includes(l)),
        ...(change.addComponents ?? []),
      ]
    },
    ...(components
      ? {
          components: async () => made,
          createComponent: async (name: string) => void made.push(name),
          renameComponent: async (name: string, to: string) =>
            void made.splice(made.indexOf(name), 1, to),
          deleteComponent: async (name: string) => void made.splice(made.indexOf(name), 1),
          roadmapDoctor: async () => [],
        }
      : {}),
  })
  return {
    ...base,
    tracker,
    plans,
    written,
    made,
    refuseWith: (why: string | undefined) => {
      refuse = why
    },
  }
}

describe('a roadmap the tracker holds too (R4)', () => {
  it('fits phases to a span moved on the tracker', () => {
    const phase = (id: string, start: string, end: string): Phase => ({
      id,
      epic: 'E-1',
      type: 'dev',
      start,
      end,
    })
    const two = [phase('a', '2027-01-04', '2027-01-08'), phase('b', '2027-01-11', '2027-01-22')]
    const days = (ps: Phase[]) => ps.map((p) => [p.start, p.end])
    // A week later on both ends: both a week later.
    expect(days(fitPhases(two, { start: '2027-01-11', end: '2027-01-29' }))).toEqual([
      ['2027-01-11', '2027-01-15'],
      ['2027-01-18', '2027-01-29'],
    ])
    // Only the start: the first one starts there; past its end, it is that one day.
    expect(days(fitPhases(two, { start: '2027-01-06', end: '2027-01-22' }))).toEqual([
      ['2027-01-06', '2027-01-08'],
      ['2027-01-11', '2027-01-22'],
    ])
    expect(days(fitPhases(two, { start: '2027-01-10', end: '2027-01-22' }))).toEqual([
      ['2027-01-10', '2027-01-10'],
      ['2027-01-11', '2027-01-22'],
    ])
    // Moved past the first phase into the second: the second is cut there too, so the phases
    // span what the tracker holds and nothing is written back over it.
    expect(days(fitPhases(two, { start: '2027-01-13', end: '2027-01-22' }))).toEqual([
      ['2027-01-13', '2027-01-13'],
      ['2027-01-13', '2027-01-22'],
    ])
    expect(days(fitPhases(two, { start: '2027-01-04', end: '2027-01-06' }))).toEqual([
      ['2027-01-04', '2027-01-06'],
      ['2027-01-06', '2027-01-06'],
    ])
    // Only the end: the last one ends there.
    expect(days(fitPhases(two, { start: '2027-01-04', end: '2027-01-26' }))).toEqual([
      ['2027-01-04', '2027-01-08'],
      ['2027-01-11', '2027-01-26'],
    ])
    // Both by different days: moved so the starts meet, then the end.
    expect(days(fitPhases(two, { start: '2027-01-05', end: '2027-01-20' }))).toEqual([
      ['2027-01-05', '2027-01-09'],
      ['2027-01-12', '2027-01-20'],
    ])
  })

  it('reads tags and categories off the labels, a new prefixed one making a category', async () => {
    const { store, tracker } = planned()
    const map = await readRoadmap(tracker, store)
    expect(map.synced).toBe(true)
    expect(map.settings.categories.map((c) => c.name)).toEqual(['CDP-Fundation'])
    const first = map.epics[0]
    expect(first).toMatchObject({
      ref: 'E-1',
      tag: 'MVP',
      category: map.settings.categories[0]?.id,
    })
    // An epic with a span and no phases shows the span, to be given a type.
    expect(map.epics.find((e) => e.ref === 'E-2')).toMatchObject({
      phases: [],
      span: { start: '2027-01-04', end: '2027-01-15' },
    })
    // Read again, the category is not made twice.
    expect((await readRoadmap(tracker, store)).settings.categories).toHaveLength(1)
  })

  it('writes the span of the phases, and moves them when the span moves there', async () => {
    const { store, tracker, plans, written, refuseWith } = planned()
    const deps = { tracker, store }
    const research = await addPhase(deps, admin, 'E-3', {
      type: 'research',
      start: '2027-01-04',
      end: '2027-01-08',
    })
    await addPhase(deps, admin, 'E-3', { type: 'dev', start: '2027-01-11', end: '2027-01-22' })
    expect(plans.get('E-3')).toMatchObject({ start: '2027-01-04', end: '2027-01-22' })
    // Inside the span already: nothing to write.
    const before = written.length
    await updatePhase(deps, admin, research.id, { end: '2027-01-07' })
    expect(written).toHaveLength(before)

    // Someone drags the epic a week later on the tracker.
    plans.set('E-3', { ...plans.get('E-3')!, start: '2027-01-11', end: '2027-01-29' })
    const moved = (await readRoadmap(tracker, store)).epics.find((e) => e.ref === 'E-3')
    expect(moved?.phases.map((p) => [p.start, p.end])).toEqual([
      ['2027-01-11', '2027-01-14'],
      ['2027-01-18', '2027-01-29'],
    ])

    // Refused there, the phase stays as it was here.
    refuseWith('Start date is not on the screen')
    await expect(updatePhase(deps, admin, research.id, { start: '2027-01-01' })).rejects.toThrow(
      'Start date is not on the screen',
    )
    expect((await store.roadmapPhases()).find((p) => p.id === research.id)?.start).toBe(
      '2027-01-11',
    )
    // A span the tracker lacks is written back while reading, and a refusal is told.
    plans.set('E-3', { start: null, labels: [], components: [] })
    expect((await readRoadmap(tracker, store)).unsynced).toContain('E-3: Start date')
    refuseWith(undefined)
    await readRoadmap(tracker, store)
    expect(plans.get('E-3')).toMatchObject({ start: '2027-01-11', end: '2027-01-29' })

    // The last phase gone, the span is cleared.
    for (const p of await store.roadmapPhases()) await deletePhase(deps, admin, p.id)
    expect(plans.get('E-3')?.start).toBeNull()
    expect(plans.get('E-3')?.end).toBeUndefined()
  })

  it('keeps only the end on a tracker with no start day, and writes it once', async () => {
    const { store, tracker, plans, written } = planned()
    const deps = { tracker, store }
    plans.set('E-3', { labels: [], components: [] })
    await addPhase(deps, admin, 'E-3', { type: 'dev', start: '2027-01-11', end: '2027-01-22' })
    const before = written.length
    await readRoadmap(tracker, store)
    await readRoadmap(tracker, store)
    expect(written).toHaveLength(before)
    expect(plans.get('E-3')).toMatchObject({ end: '2027-01-22' })
  })

  it('swaps the tag and category labels, leaving the others, and keeps only the order', async () => {
    const { store, tracker, plans, placements } = planned()
    const deps = { tracker, store }
    const journey = await createCategory(deps, admin, 'User Journey')
    await placeEpic(deps, admin, 'E-1', { tag: 'MMP', category: journey.id, position: 3 })
    expect(plans.get('E-1')?.labels.toSorted()).toEqual(['MMP', 'cat:User-Journey', 'other'])
    expect(placements).toEqual([{ epic: 'E-1', position: 3 }])
    const read = (await readRoadmap(tracker, store)).epics.find((e) => e.ref === 'E-1')
    expect(read).toMatchObject({ tag: 'MMP', category: journey.id })

    await renameCategory(deps, admin, journey.id, 'Journeys')
    expect(plans.get('E-1')?.labels).toContain('cat:Journeys')
    await deleteCategory(deps, admin, journey.id)
    await placeEpic(deps, admin, 'E-1', { tag: null })
    expect(plans.get('E-1')?.labels).toEqual(['other'])
  })

  it('makes, renames and deletes components for categories kept in them', async () => {
    const { store, tracker, plans, made } = planned(true)
    const deps = { tracker, store }
    await saveRoadmapSettings(deps, admin, undefined, {
      ...DEFAULT_ROADMAP,
      categoriesIn: { kind: 'components' },
    })
    const cdp = await createCategory(deps, admin, 'CDP Fundation')
    expect(made).toEqual(['CDP Fundation'])
    await placeEpic(deps, admin, 'E-2', { category: cdp.id })
    expect(plans.get('E-2')?.components).toEqual(['CDP Fundation'])
    await renameCategory(deps, admin, cdp.id, 'CDP')
    expect(made).toEqual(['CDP'])
    await deleteCategory(deps, admin, cdp.id)
    expect(made).toEqual([])
  })

  it('takes the categories along when they move from labels to components', async () => {
    const { store, tracker, plans, made } = planned(true)
    const deps = { tracker, store }
    const { settings, version } = await readRoadmap(tracker, store)
    await saveRoadmapSettings(deps, admin, version, {
      ...settings,
      categoriesIn: { kind: 'components' },
    })
    expect(made).toEqual(['CDP-Fundation'])
    expect(plans.get('E-1')).toMatchObject({
      labels: ['MVP', 'other'],
      components: ['CDP-Fundation'],
    })
    const read = await readRoadmap(tracker, store)
    expect(read.epics.find((e) => e.ref === 'E-1')?.category).toBe(read.settings.categories[0]?.id)
  })

  it('takes the categories back to labels, and along when only the prefix changes', async () => {
    const { store, tracker, plans } = planned(true)
    const deps = { tracker, store }
    const move = async (categoriesIn: RoadmapSettings['categoriesIn']) => {
      const { settings, version } = await readRoadmap(tracker, store)
      await saveRoadmapSettings(deps, admin, version, { ...settings, categoriesIn })
    }
    const categoryOfE1 = async () => {
      const read = await readRoadmap(tracker, store)
      const id = read.epics.find((e) => e.ref === 'E-1')?.category
      return read.settings.categories.find((c) => c.id === id)?.name
    }
    await move({ kind: 'components' })
    await move({ kind: 'labels', prefix: 'area:' })
    expect(plans.get('E-1')).toMatchObject({
      labels: expect.arrayContaining(['MVP', 'other', 'area:CDP-Fundation']),
      components: [],
    })
    expect(await categoryOfE1()).toBe('CDP-Fundation')
    await move({ kind: 'labels', prefix: 'cat:' })
    expect(plans.get('E-1')?.labels).toEqual(
      expect.arrayContaining(['MVP', 'other', 'cat:CDP-Fundation']),
    )
    expect(plans.get('E-1')?.labels).not.toContain('area:CDP-Fundation')
    expect(await categoryOfE1()).toBe('CDP-Fundation')
    // Only one category all along: moving never made a second of the same.
    expect((await readRoadmap(tracker, store)).settings.categories).toHaveLength(1)
  })

  it('refuses components when the tracker says it cannot make them', async () => {
    const { store, tracker } = planned(true)
    const refusing = Object.assign(Object.create(tracker) as typeof tracker, {
      roadmapDoctor: async () => [
        { level: 'error' as const, message: 'needs Administer projects' },
      ],
    })
    await expect(
      saveRoadmapSettings({ tracker: refusing, store }, admin, undefined, {
        ...DEFAULT_ROADMAP,
        categoriesIn: { kind: 'components' },
      }),
    ).rejects.toThrow('needs Administer projects')
    expect(() =>
      parseRoadmapSettings({ ...DEFAULT_ROADMAP, categoriesIn: { kind: 'labels', prefix: 'c t' } }),
    ).toThrow(InvalidInput)
  })
})
