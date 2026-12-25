import type { Account } from '../../domain/account'
import {
  calendarDay,
  DEFAULT_ROADMAP,
  PHASE_COLOURS,
  type Category,
  type EpicPlacement,
  type Phase,
  type RoadmapSettings,
} from '../../domain/roadmap'
import type { Workflow } from '../../domain/workflow'
import type { Epic, Ref, WorkUnit } from '../../domain/work-unit'
import { Forbidden } from '../forbidden'
import { InvalidInput } from '../invalid-input'
import { NotFound } from '../not-found'
import type { StorePort } from '../ports/store'
import type { TrackerPort } from '../ports/tracker'
import { SettingsConflict } from '../settings-conflict'

export interface RoadmapEpic extends Epic {
  tag?: string
  // A category of the settings; left out, the epic is in none.
  category?: string
  phases: Phase[]
}

export interface Roadmap {
  settings: RoadmapSettings
  // The settings' version, for a save to start from; unset while never saved.
  version?: number
  // Category by category in the settings' order, those in none last; within one, by position,
  // then as the tracker lists them.
  epics: RoadmapEpic[]
}

// Planning the roadmap decides what the team works on next, as sprints do (D206).
function assertPlans(actor: Account): void {
  if (actor.access === 'member')
    throw new Forbidden('only an admin or a maintainer changes the roadmap')
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const text = (v: unknown, what: string): string => {
  if (typeof v !== 'string' || v.trim() === '') throw new InvalidInput(`${what} needs a name`)
  return v.trim()
}

const day = (v: unknown, what: string): string => {
  const found = typeof v === 'string' ? calendarDay(v) : undefined
  if (found === undefined) throw new InvalidInput(`${what} is not a day as YYYY-MM-DD`)
  return found
}

const unique = (names: readonly string[], what: string): void => {
  const seen = new Set<string>()
  for (const n of names) {
    if (seen.has(n)) throw new InvalidInput(`${what} ${n} is there twice`)
    seen.add(n)
  }
}

// What a saved roadmap document holds, checked whole before it is written.
export function parseRoadmapSettings(value: unknown): RoadmapSettings {
  if (!isRecord(value)) throw new InvalidInput('the roadmap settings are an object')
  const list = (key: string): unknown[] => {
    const v = value[key]
    if (!Array.isArray(v)) throw new InvalidInput(`${key} is a list`)
    return v
  }
  const phaseTypes = list('phaseTypes').map((t) => {
    if (!isRecord(t)) throw new InvalidInput('a phase type has an id, a name and a colour')
    const colour = t['colour']
    if (typeof colour !== 'string' || !(PHASE_COLOURS as readonly string[]).includes(colour))
      throw new InvalidInput(`a phase type's colour is one of ${PHASE_COLOURS.join(', ')}`)
    return { id: text(t['id'], 'a phase type id'), name: text(t['name'], 'a phase type'), colour }
  })
  if (phaseTypes.length === 0) throw new InvalidInput('the roadmap needs a phase type')
  unique(
    phaseTypes.map((t) => t.id),
    'the phase type',
  )
  const tags = list('tags').map((t) => text(t, 'a tag'))
  unique(tags, 'the tag')
  const counted = value['counted']
  if (typeof counted !== 'string' || !phaseTypes.some((t) => t.id === counted))
    throw new InvalidInput('counted is the id of one of the phase types')
  const holidays = list('holidays').map((h) => {
    if (!isRecord(h)) throw new InvalidInput('a holiday has a name, a start and an end')
    const name = text(h['name'], 'a holiday')
    const start = day(h['start'], `${name}'s start`)
    const end = day(h['end'], `${name}'s end`)
    if (end < start) throw new InvalidInput(`${name} ends before it starts`)
    return { name, start, end }
  })
  const categories = list('categories').map((c) => {
    if (!isRecord(c)) throw new InvalidInput('a category has an id and a name')
    return { id: text(c['id'], 'a category id'), name: text(c['name'], 'a category') }
  })
  unique(
    categories.map((c) => c.id),
    'the category',
  )
  return { phaseTypes, tags, counted, holidays, categories }
}

async function settingsOf(
  store: StorePort,
): Promise<{ settings: RoadmapSettings; version?: number }> {
  const saved = await store.latestSettings('roadmap')
  return saved === undefined
    ? { settings: DEFAULT_ROADMAP }
    : { settings: saved.value as RoadmapSettings, version: saved.version }
}

export async function readRoadmap(tracker: TrackerPort, store: StorePort): Promise<Roadmap> {
  const [epics, placements, phases, { settings, version }] = await Promise.all([
    tracker.epics?.() ?? Promise.resolve([]),
    store.epicPlacements(),
    store.roadmapPhases(),
    settingsOf(store),
  ])
  const placed = new Map(placements.map((p) => [p.epic, p]))
  const order = new Map(settings.categories.map((c, i) => [c.id, i]))
  const rows = epics.map((e, listed) => {
    const p = placed.get(e.ref)
    const category = p?.category !== undefined && order.has(p.category) ? p.category : undefined
    const row: RoadmapEpic = {
      ref: e.ref,
      title: e.title,
      ...(p?.tag !== undefined && settings.tags.includes(p.tag) ? { tag: p.tag } : {}),
      ...(category === undefined ? {} : { category }),
      phases: phases
        .filter((ph) => ph.epic === e.ref)
        .sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end)),
    }
    const group = category === undefined ? settings.categories.length : (order.get(category) ?? 0)
    return { row, key: [group, p?.position ?? Number.MAX_SAFE_INTEGER, listed] as const }
  })
  rows.sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1] || a.key[2] - b.key[2])
  return {
    settings,
    ...(version === undefined ? {} : { version }),
    epics: rows.map((r) => r.row),
  }
}

export async function saveRoadmapSettings(
  store: StorePort,
  actor: Account,
  expected: number | undefined,
  value: unknown,
): Promise<number> {
  assertPlans(actor)
  const settings = parseRoadmapSettings(value)
  // A phase keeps its type: one still in use stays, or the phase would be drawn as nothing.
  const kept = new Set(settings.phaseTypes.map((t) => t.id))
  const orphaned = (await store.roadmapPhases()).filter((p) => !kept.has(p.type))
  if (orphaned.length > 0) {
    const was = (await settingsOf(store)).settings.phaseTypes
    const names = [
      ...new Set(orphaned.map((p) => was.find((t) => t.id === p.type)?.name ?? p.type)),
    ]
    throw new InvalidInput(
      `${orphaned.length} ${orphaned.length === 1 ? 'phase is' : 'phases are'} still ${names.join(', ')}: change or delete ${orphaned.length === 1 ? 'it' : 'them'} first`,
    )
  }
  return (await store.saveSettings('roadmap', expected, settings, actor.displayName)).version
}

// Read, change, write: a lost race with another save tries again on what it saved.
async function changeSettings(
  store: StorePort,
  actor: Account,
  change: (s: RoadmapSettings) => RoadmapSettings,
): Promise<RoadmapSettings> {
  for (let attempt = 0; ; attempt++) {
    const { settings, version } = await settingsOf(store)
    const next = parseRoadmapSettings(change(settings))
    try {
      await store.saveSettings('roadmap', version, next, actor.displayName)
      return next
    } catch (e) {
      if (!(e instanceof SettingsConflict) || attempt === 2) throw e
    }
  }
}

export async function createCategory(
  store: StorePort,
  actor: Account,
  name: string,
): Promise<Category> {
  assertPlans(actor)
  const category = { id: crypto.randomUUID(), name: text(name, 'a category') }
  await changeSettings(store, actor, (s) => ({ ...s, categories: [...s.categories, category] }))
  return category
}

export async function renameCategory(
  store: StorePort,
  actor: Account,
  id: string,
  name: string,
): Promise<Category> {
  assertPlans(actor)
  const category = { id, name: text(name, 'a category') }
  await changeSettings(store, actor, (s) => {
    if (!s.categories.some((c) => c.id === id)) throw new NotFound(`there is no category ${id}`)
    return { ...s, categories: s.categories.map((c) => (c.id === id ? category : c)) }
  })
  return category
}

// Moves a category to the index-th place among them, the first at 0; past the end, last.
export async function moveCategory(
  store: StorePort,
  actor: Account,
  id: string,
  index: number,
): Promise<Category[]> {
  assertPlans(actor)
  if (!Number.isInteger(index) || index < 0) throw new InvalidInput('position is 0 or more')
  return (
    await changeSettings(store, actor, (s) => {
      const moving = s.categories.find((c) => c.id === id)
      if (moving === undefined) throw new NotFound(`there is no category ${id}`)
      const rest = s.categories.filter((c) => c.id !== id)
      rest.splice(Math.min(index, rest.length), 0, moving)
      return { ...s, categories: rest }
    })
  ).categories
}

// Its epics are left in no category.
export async function deleteCategory(store: StorePort, actor: Account, id: string): Promise<void> {
  assertPlans(actor)
  await changeSettings(store, actor, (s) => {
    if (!s.categories.some((c) => c.id === id)) throw new NotFound(`there is no category ${id}`)
    return { ...s, categories: s.categories.filter((c) => c.id !== id) }
  })
  for (const p of await store.epicPlacements())
    if (p.category === id) {
      const { category: _, ...rest } = p
      await store.savePlacement(rest)
    }
}

async function epicOf(tracker: TrackerPort, ref: Ref): Promise<Epic> {
  const epic = ((await tracker.epics?.()) ?? []).find((e) => e.ref === ref)
  if (epic === undefined) throw new NotFound(`there is no epic ${ref}`)
  return epic
}

export interface PlacementPatch {
  // null takes it off; undefined leaves it.
  tag?: string | null | undefined
  category?: string | null | undefined
  position?: number | undefined
}

// Marks an epic's scope, moves it to another category, or to another place in its own.
export async function placeEpic(
  deps: { tracker: TrackerPort; store: StorePort },
  actor: Account,
  ref: Ref,
  patch: PlacementPatch,
): Promise<EpicPlacement> {
  assertPlans(actor)
  const { tracker, store } = deps
  await epicOf(tracker, ref)
  const { settings } = await settingsOf(store)
  if (typeof patch.tag === 'string' && !settings.tags.includes(patch.tag))
    throw new InvalidInput(`${patch.tag} is not a tag: ${settings.tags.join(', ')}`)
  if (
    typeof patch.category === 'string' &&
    !settings.categories.some((c) => c.id === patch.category)
  )
    throw new NotFound(`there is no category ${patch.category}`)
  if (patch.position !== undefined && !Number.isInteger(patch.position))
    throw new InvalidInput('position is a whole number')
  const was = (await store.epicPlacements()).find((p) => p.epic === ref)
  const tag = patch.tag === undefined ? was?.tag : (patch.tag ?? undefined)
  const category = patch.category === undefined ? was?.category : (patch.category ?? undefined)
  const placement: EpicPlacement = {
    epic: ref,
    ...(tag === undefined ? {} : { tag }),
    ...(category === undefined ? {} : { category }),
    position: patch.position ?? was?.position ?? 0,
  }
  await store.savePlacement(placement)
  return placement
}

// undefined leaves a field as it is.
export interface PhasePatch {
  type?: string | undefined
  start?: string | undefined
  end?: string | undefined
}

const checked = (settings: RoadmapSettings, phase: Phase): Phase => {
  if (!settings.phaseTypes.some((t) => t.id === phase.type))
    throw new InvalidInput(
      `${phase.type} is not a phase type: ${settings.phaseTypes.map((t) => t.id).join(', ')}`,
    )
  const start = day(phase.start, 'the start')
  const end = day(phase.end, 'the end')
  if (end < start) throw new InvalidInput('a phase ends on or after the day it starts')
  return { ...phase, start, end }
}

export async function addPhase(
  deps: { tracker: TrackerPort; store: StorePort },
  actor: Account,
  epic: Ref,
  phase: { type: string; start: string; end: string },
): Promise<Phase> {
  assertPlans(actor)
  const { tracker, store } = deps
  await epicOf(tracker, epic)
  const { settings } = await settingsOf(store)
  const made = checked(settings, { id: crypto.randomUUID(), epic, ...phase })
  await store.savePhase(made)
  return made
}

export async function updatePhase(
  store: StorePort,
  actor: Account,
  id: string,
  patch: PhasePatch,
): Promise<Phase> {
  assertPlans(actor)
  const was = (await store.roadmapPhases()).find((p) => p.id === id)
  if (was === undefined) throw new NotFound(`there is no phase ${id}`)
  const { settings } = await settingsOf(store)
  const given = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined))
  const next = checked(settings, { ...was, ...given })
  await store.savePhase(next)
  return next
}

export async function deletePhase(store: StorePort, actor: Account, id: string): Promise<void> {
  assertPlans(actor)
  if (!(await store.roadmapPhases()).some((p) => p.id === id))
    throw new NotFound(`there is no phase ${id}`)
  await store.deletePhase(id)
}

// The items under an epic, for opening its row (D209): those on the board, and with a backlog
// those waiting in it or planned into a sprint. Done items in a closed sprint are left out.
export async function epicItems(
  tracker: TrackerPort,
  workflow: Workflow,
  ref: Ref,
): Promise<WorkUnit[]> {
  const [listed, plan] = await Promise.all([
    tracker.list(
      'item',
      workflow.statuses.map((s) => s.id),
    ),
    tracker.plan?.(workflow.roles.done),
  ])
  const found = new Map<Ref, WorkUnit>()
  for (const item of [...listed, ...(plan ?? []).flatMap((g) => g.items)])
    if (item.epic?.ref === ref) found.set(item.ref, item)
  return [...found.values()]
}
