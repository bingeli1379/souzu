import { plansWork, type Account } from '../../domain/account'
import {
  calendarDay,
  CATEGORY_PREFIX,
  DEFAULT_ROADMAP,
  fitPhases,
  labelOf,
  PHASE_COLOURS,
  spanOf,
  UNORDERED,
  type Category,
  type EpicPlacement,
  type Phase,
  type RoadmapSettings,
} from '../../domain/roadmap'
import type { EpicPlace } from '../../domain/card-filter'
import type { Workflow } from '../../domain/workflow'
import type { Epic, EpicPlan, EpicPlanChange, Ref, WorkUnit } from '../../domain/work-unit'
import { Forbidden } from '../forbidden'
import { InvalidInput } from '../invalid-input'
import { NotFound } from '../not-found'
import type { StorePort } from '../ports/store'
import type { TrackerPort } from '../ports/tracker'
import { SettingsConflict } from '../settings-conflict'

export interface RoadmapEpic {
  ref: Ref
  title: string
  tag?: string
  // A category of the settings; left out, the epic is in none.
  category?: string
  phases: Phase[]
  // The span the tracker holds for an epic with no phases yet (R4): drawn as a bar of no
  // phase type, which becomes a phase once someone gives it one.
  span?: { start: string; end: string }
}

export interface Roadmap {
  settings: RoadmapSettings
  // The settings' version, for a save to start from; unset while never saved.
  version?: number
  // Category by category in the settings' order, those in none last; within one, by position,
  // then as the tracker lists them.
  epics: RoadmapEpic[]
  // Whether the tracker holds the epics' spans, tags and categories too (R4), as Jira does.
  synced: boolean
  // What the tracker refused while the roadmap was read, e.g. a field missing from the
  // epic's screen; unset when it took everything.
  unsynced?: string
}

type Deps = { tracker: TrackerPort; store: StorePort }

// Who wrote what souzu changed on its own while reading the tracker (R4).
const SYNC_AUTHOR = 'souzu'

// Planning the roadmap decides what the team works on next, as sprints do (D206).
function assertPlans(actor: Account): void {
  if (!plansWork(actor)) throw new Forbidden('only an admin or a maintainer changes the roadmap')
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
  const where = value['categoriesIn']
  if (where === undefined) return { phaseTypes, tags, counted, holidays, categories }
  if (!isRecord(where) || (where['kind'] !== 'labels' && where['kind'] !== 'components'))
    throw new InvalidInput('categoriesIn is labels with a prefix, or components')
  if (where['kind'] === 'components')
    return { phaseTypes, tags, counted, holidays, categories, categoriesIn: { kind: 'components' } }
  const prefix = where['prefix']
  if (typeof prefix !== 'string' || prefix === '' || /\s/.test(prefix))
    throw new InvalidInput('the category prefix is a label start without spaces, e.g. cat:')
  return {
    phaseTypes,
    tags,
    counted,
    holidays,
    categories,
    categoriesIn: { kind: 'labels', prefix },
  }
}

// How a category is marked on an epic the tracker plans (R4): a label with the prefix, or a
// component of the same name.
function marksOf(settings: RoadmapSettings) {
  const where = settings.categoriesIn ?? { kind: 'labels', prefix: CATEGORY_PREFIX }
  if (where.kind === 'components')
    return {
      on: (plan: EpicPlan): string[] => plan.components,
      mark: (name: string): string => name,
      nameOf: (mark: string): string => mark,
      change: (add: string[], remove: string[]): EpicPlanChange => ({
        addComponents: add,
        removeComponents: remove,
      }),
    }
  return {
    on: (plan: EpicPlan): string[] => plan.labels.filter((l) => l.startsWith(where.prefix)),
    mark: (name: string): string => `${where.prefix}${labelOf(name)}`,
    nameOf: (mark: string): string => mark.slice(where.prefix.length),
    change: (add: string[], remove: string[]): EpicPlanChange => ({
      addLabels: add,
      removeLabels: remove,
    }),
  }
}

const merged = (a: EpicPlanChange, b: EpicPlanChange): EpicPlanChange => {
  const out: EpicPlanChange = { ...a, ...b }
  for (const key of ['addLabels', 'removeLabels', 'addComponents', 'removeComponents'] as const) {
    const both = [...(a[key] ?? []), ...(b[key] ?? [])]
    if (both.length > 0) out[key] = [...new Set(both)]
    else delete out[key]
  }
  return out
}

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e))

async function settingsOf(
  store: StorePort,
): Promise<{ settings: RoadmapSettings; version?: number }> {
  const saved = await store.latestSettings('roadmap')
  return saved === undefined
    ? { settings: DEFAULT_ROADMAP }
    : { settings: saved.value as RoadmapSettings, version: saved.version }
}

// One sync at a time, kept per store object; the server hands every board the same one, so
// in practice one at a time overall. Two reads at once would move the same phases twice.
const syncing = new WeakMap<StorePort, Promise<unknown>>()

function serially<T>(store: StorePort, run: () => Promise<T>): Promise<T> {
  const before = syncing.get(store) ?? Promise.resolve()
  const next = before.then(run, run)
  syncing.set(
    store,
    next.catch(() => undefined),
  )
  return next
}

// Takes what was changed on the tracker since souzu last wrote it (roadmap.md, Jira sync): a
// category nobody made here becomes one, and a span moved there moves the phases. A span the
// tracker lacks or holds wrong is written back. Returns what the tracker refused.
async function syncFromTracker(
  tracker: TrackerPort,
  store: StorePort,
  epics: readonly Epic[],
): Promise<{ phases: Phase[]; settings: RoadmapSettings; version?: number; unsynced?: string }> {
  let { settings, version } = await settingsOf(store)
  const marks = marksOf(settings)
  const known = new Set(settings.categories.map((c) => marks.mark(c.name)))
  const fresh = [
    ...new Set(epics.flatMap((e) => (e.plan === undefined ? [] : marks.on(e.plan)))),
  ].filter((m) => !known.has(m) && marks.nameOf(m).trim() !== '')
  if (fresh.length > 0)
    ({ settings, version } = await changeSettings(store, SYNC_AUTHOR, (s) => {
      const have = new Set(s.categories.map((c) => marksOf(s).mark(c.name)))
      return {
        ...s,
        categories: [
          ...s.categories,
          ...fresh
            .filter((m) => !have.has(m))
            .map((m) => ({ id: crypto.randomUUID(), name: marks.nameOf(m) })),
        ],
      }
    }))
  const all = await store.roadmapPhases()
  const refused: string[] = []
  const kept = await Promise.all(
    epics.map(async (epic): Promise<Phase[]> => {
      const own = all.filter((p) => p.epic === epic.ref)
      const was = spanOf(own)
      if (epic.plan === undefined || was === undefined) return own
      const { start, end } = epic.plan
      const to = { start: start ?? was.start, end: end ?? was.end }
      const fitted =
        to.start > to.end || (to.start === was.start && to.end === was.end)
          ? own
          : fitPhases(own, to)
      for (const p of fitted)
        if (own.some((o) => o.id === p.id && (o.start !== p.start || o.end !== p.end)))
          await store.savePhase(p)
      const now = spanOf(fitted)
      const startOff = start !== undefined && now?.start !== start
      if (now !== undefined && (startOff || now.end !== end))
        try {
          await tracker.planEpic?.(epic.ref, {
            ...(start === undefined ? {} : { start: now.start }),
            end: now.end,
          })
        } catch (e) {
          refused.push(`${epic.ref}: ${messageOf(e)}`)
        }
      return fitted
    }),
  )
  const theirs = new Set(epics.map((e) => e.ref))
  return {
    phases: [...kept.flat(), ...all.filter((p) => !theirs.has(p.epic))],
    settings,
    ...(version === undefined ? {} : { version }),
    ...(refused.length === 0 ? {} : { unsynced: refused.join('; ') }),
  }
}

// Which tag and category an epic has. A tracker that plans epics holds them itself; the store
// then keeps only the epics' order.
function placesOf(settings: RoadmapSettings, placed: ReadonlyMap<Ref, EpicPlacement>) {
  const marks = marksOf(settings)
  return (e: Epic): Omit<EpicPlace, 'ref'> => {
    const { plan } = e
    const kept = placed.get(e.ref)
    const marked = plan === undefined ? [] : marks.on(plan)
    const tag = settings.tags.find((t) =>
      plan === undefined ? t === kept?.tag : plan.labels.includes(labelOf(t)),
    )
    const category = settings.categories.find((c) =>
      plan === undefined ? c.id === kept?.category : marked.includes(marks.mark(c.name)),
    )?.id
    return {
      ...(tag === undefined ? {} : { tag }),
      ...(category === undefined ? {} : { category }),
    }
  }
}

export interface PlacedEpics {
  epics: (Epic & EpicPlace)[]
  // What the roadmap can tag an epic with and group it under, for narrowing the board (D220).
  tags: string[]
  categories: Category[]
}

// The open epics with where the roadmap has them. Unlike readRoadmap, brings nothing in from
// the tracker and writes nothing back.
export async function placedEpics(tracker: TrackerPort, store: StorePort): Promise<PlacedEpics> {
  const [epics, placements, { settings }] = await Promise.all([
    tracker.epics?.() ?? Promise.resolve([]),
    store.epicPlacements(),
    settingsOf(store),
  ])
  const placeOf = placesOf(settings, new Map(placements.map((p) => [p.epic, p])))
  return {
    epics: epics.map((e) => ({ ...e, ...placeOf(e) })),
    tags: settings.tags,
    categories: settings.categories,
  }
}

export async function readRoadmap(tracker: TrackerPort, store: StorePort): Promise<Roadmap> {
  const synced = tracker.planEpic !== undefined
  const [epics, placements, read] = await Promise.all([
    tracker.epics?.() ?? Promise.resolve([]),
    store.epicPlacements(),
    synced ? Promise.resolve(undefined) : Promise.all([store.roadmapPhases(), settingsOf(store)]),
  ])
  const { phases, settings, version, unsynced } =
    read === undefined
      ? await serially(store, () => syncFromTracker(tracker, store, epics))
      : { phases: read[0], ...read[1], unsynced: undefined }
  const placed = new Map(placements.map((p) => [p.epic, p]))
  const order = new Map(settings.categories.map((c, i) => [c.id, i]))
  const placeOf = placesOf(settings, placed)
  const rows = epics.map((e, listed) => {
    const p = placed.get(e.ref)
    const { tag, category } = placeOf(e)
    const own = phases
      .filter((ph) => ph.epic === e.ref)
      .sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end))
    const from = e.plan?.start ?? e.plan?.end ?? undefined
    const to = e.plan?.end ?? e.plan?.start ?? undefined
    const row: RoadmapEpic = {
      ref: e.ref,
      title: e.title,
      ...(tag === undefined ? {} : { tag }),
      ...(category === undefined ? {} : { category }),
      phases: own,
      ...(own.length === 0 && from !== undefined && to !== undefined
        ? { span: from <= to ? { start: from, end: to } : { start: to, end: from } }
        : {}),
    }
    const group = category === undefined ? settings.categories.length : (order.get(category) ?? 0)
    return { row, key: [group, p?.position ?? UNORDERED, listed] as const }
  })
  rows.sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1] || a.key[2] - b.key[2])
  return {
    settings,
    ...(version === undefined ? {} : { version }),
    epics: rows.map((r) => r.row),
    synced,
    ...(unsynced === undefined ? {} : { unsynced }),
  }
}

export async function saveRoadmapSettings(
  deps: Deps,
  actor: Account,
  expected: number | undefined,
  value: unknown,
): Promise<number> {
  assertPlans(actor)
  const { tracker, store } = deps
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
  // Categories as components are made on the tracker, which takes a right a plain account
  // lacks: refused here rather than at the first category.
  if (settings.categoriesIn?.kind === 'components' && tracker.planEpic !== undefined) {
    if (tracker.components === undefined)
      throw new InvalidInput('this tracker has no components to keep categories in')
    const errors = ((await tracker.roadmapDoctor?.(true)) ?? []).filter((f) => f.level === 'error')
    if (errors.length > 0) throw new InvalidInput(errors.map((f) => f.message).join('; '))
  }
  if (tracker.planEpic !== undefined) await moveCategoryMarks(tracker, store, settings)
  return (await store.saveSettings('roadmap', expected, settings, actor.displayName)).version
}

// Categories kept somewhere else on the tracker (labels to components, or another prefix) go
// along: their components are made, and each epic's old mark becomes the new one. Done before
// the settings are kept, so a refusal there leaves both as they were.
async function moveCategoryMarks(
  tracker: TrackerPort,
  store: StorePort,
  next: RoadmapSettings,
): Promise<void> {
  const was = (await settingsOf(store)).settings
  const from = marksOf(was)
  const to = marksOf(next)
  if (from.mark('x') === to.mark('x') && sameKind(was, next)) return
  if (usesComponents(tracker, next)) {
    const have = (await tracker.components?.()) ?? []
    for (const c of next.categories)
      if (!have.includes(c.name)) await tracker.createComponent?.(c.name)
  }
  for (const e of (await tracker.epics?.()) ?? []) {
    if (e.plan === undefined) continue
    const on = from.on(e.plan)
    const kept = next.categories.filter((c) => {
      const old = was.categories.find((w) => w.id === c.id)
      return old !== undefined && on.includes(from.mark(old.name))
    })
    if (kept.length === 0) continue
    const old = kept.map((c) => from.mark(was.categories.find((w) => w.id === c.id)?.name ?? ''))
    await tracker.planEpic?.(
      e.ref,
      merged(
        from.change([], old),
        to.change(
          kept.map((c) => to.mark(c.name)),
          [],
        ),
      ),
    )
  }
}

const sameKind = (a: RoadmapSettings, b: RoadmapSettings): boolean =>
  (a.categoriesIn?.kind ?? 'labels') === (b.categoriesIn?.kind ?? 'labels')

// Read, change, write: a lost race with another save tries again on what it saved.
async function changeSettings(
  store: StorePort,
  author: string,
  change: (s: RoadmapSettings) => RoadmapSettings,
): Promise<{ settings: RoadmapSettings; version: number }> {
  for (let attempt = 0; ; attempt++) {
    const { settings, version } = await settingsOf(store)
    const next = parseRoadmapSettings(change(settings))
    try {
      return {
        settings: next,
        version: (await store.saveSettings('roadmap', version, next, author)).version,
      }
    } catch (e) {
      if (!(e instanceof SettingsConflict) || attempt === 2) throw e
    }
  }
}

// The tracker's epics in a category, by the mark it carries there.
async function epicsMarked(tracker: TrackerPort, mark: string, settings: RoadmapSettings) {
  const marks = marksOf(settings)
  return ((await tracker.epics?.()) ?? []).filter(
    (e) => e.plan !== undefined && marks.on(e.plan).includes(mark),
  )
}

const usesComponents = (tracker: TrackerPort, settings: RoadmapSettings): boolean =>
  tracker.planEpic !== undefined && settings.categoriesIn?.kind === 'components'

export async function createCategory(deps: Deps, actor: Account, name: string): Promise<Category> {
  assertPlans(actor)
  const { tracker, store } = deps
  const category = { id: crypto.randomUUID(), name: text(name, 'a category') }
  const { settings } = await settingsOf(store)
  if (
    usesComponents(tracker, settings) &&
    !((await tracker.components?.()) ?? []).includes(category.name)
  )
    await tracker.createComponent?.(category.name)
  await changeSettings(store, actor.displayName, (s) => ({
    ...s,
    categories: [...s.categories, category],
  }))
  return category
}

export async function renameCategory(
  deps: Deps,
  actor: Account,
  id: string,
  name: string,
): Promise<Category> {
  assertPlans(actor)
  const { tracker, store } = deps
  const category = { id, name: text(name, 'a category') }
  const { settings } = await settingsOf(store)
  const was = settings.categories.find((c) => c.id === id)
  if (was === undefined) throw new NotFound(`there is no category ${id}`)
  // The tracker first: refused there, the name stays as it was on both sides.
  if (tracker.planEpic !== undefined && was.name !== category.name) {
    const marks = marksOf(settings)
    if (usesComponents(tracker, settings)) {
      if (((await tracker.components?.()) ?? []).includes(was.name))
        await tracker.renameComponent?.(was.name, category.name)
      else await tracker.createComponent?.(category.name)
    } else
      for (const e of await epicsMarked(tracker, marks.mark(was.name), settings))
        await tracker.planEpic(
          e.ref,
          marks.change([marks.mark(category.name)], [marks.mark(was.name)]),
        )
  }
  await changeSettings(store, actor.displayName, (s) => {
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
    await changeSettings(store, actor.displayName, (s) => {
      const moving = s.categories.find((c) => c.id === id)
      if (moving === undefined) throw new NotFound(`there is no category ${id}`)
      const rest = s.categories.filter((c) => c.id !== id)
      rest.splice(Math.min(index, rest.length), 0, moving)
      return { ...s, categories: rest }
    })
  ).settings.categories
}

// Its epics are left in no category; on a tracker that plans epics, its mark comes off them,
// and a component is deleted there.
export async function deleteCategory(deps: Deps, actor: Account, id: string): Promise<void> {
  assertPlans(actor)
  const { tracker, store } = deps
  const { settings } = await settingsOf(store)
  const was = settings.categories.find((c) => c.id === id)
  if (was === undefined) throw new NotFound(`there is no category ${id}`)
  if (tracker.planEpic !== undefined) {
    const marks = marksOf(settings)
    if (usesComponents(tracker, settings)) {
      if (((await tracker.components?.()) ?? []).includes(was.name))
        await tracker.deleteComponent?.(was.name)
    } else
      for (const e of await epicsMarked(tracker, marks.mark(was.name), settings))
        await tracker.planEpic(e.ref, marks.change([], [marks.mark(was.name)]))
  }
  await changeSettings(store, actor.displayName, (s) => {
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

// Marks an epic's scope, moves it to another category, or to another place in its own. On a
// tracker that plans epics the tag and category are written there, as labels or a component,
// and only the place is kept here.
export async function placeEpic(
  deps: Deps,
  actor: Account,
  ref: Ref,
  patch: PlacementPatch,
): Promise<EpicPlacement> {
  assertPlans(actor)
  const { tracker, store } = deps
  const epic = await epicOf(tracker, ref)
  const { settings } = await settingsOf(store)
  if (typeof patch.tag === 'string' && !settings.tags.includes(patch.tag))
    throw new InvalidInput(`${patch.tag} is not a tag: ${settings.tags.join(', ')}`)
  const moveTo =
    typeof patch.category === 'string'
      ? settings.categories.find((c) => c.id === patch.category)
      : undefined
  if (typeof patch.category === 'string' && moveTo === undefined)
    throw new NotFound(`there is no category ${patch.category}`)
  if (patch.position !== undefined && !Number.isInteger(patch.position))
    throw new InvalidInput('position is a whole number')
  const was = (await store.epicPlacements()).find((p) => p.epic === ref)
  const plan = tracker.planEpic === undefined ? undefined : epic.plan
  if (plan !== undefined) {
    let change: EpicPlanChange = {}
    if (patch.tag !== undefined) {
      const next = patch.tag === null ? undefined : labelOf(patch.tag)
      const tagLabels = new Set(settings.tags.map(labelOf))
      change = merged(change, {
        addLabels: next === undefined || plan.labels.includes(next) ? [] : [next],
        removeLabels: plan.labels.filter((l) => tagLabels.has(l) && l !== next),
      })
    }
    if (patch.category !== undefined) {
      const marks = marksOf(settings)
      const next = moveTo === undefined ? undefined : marks.mark(moveTo.name)
      const on = marks.on(plan)
      change = merged(
        change,
        marks.change(
          next === undefined || on.includes(next) ? [] : [next],
          on.filter((m) => m !== next),
        ),
      )
    }
    if (Object.keys(change).length > 0) await tracker.planEpic?.(ref, change)
  }
  const tag = patch.tag === undefined ? was?.tag : (patch.tag ?? undefined)
  const category = patch.category === undefined ? was?.category : (patch.category ?? undefined)
  const position = patch.position ?? was?.position ?? UNORDERED
  await store.savePlacement(
    plan === undefined
      ? {
          epic: ref,
          ...(tag === undefined ? {} : { tag }),
          ...(category === undefined ? {} : { category }),
          position,
        }
      : { epic: ref, position },
  )
  return {
    epic: ref,
    ...(tag === undefined ? {} : { tag }),
    ...(category === undefined ? {} : { category }),
    position,
  }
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

// On a tracker that plans epics, the epic's span there follows its phases, written before
// they are kept: refused there, nothing changes here (roadmap.md, Jira sync). No phases left
// clears it.
async function writeSpan(
  tracker: TrackerPort,
  epic: Ref,
  before: readonly Phase[],
  after: readonly Phase[],
): Promise<void> {
  if (tracker.planEpic === undefined) return
  const was = spanOf(before)
  const now = spanOf(after)
  if (was?.start === now?.start && was?.end === now?.end) return
  await tracker.planEpic(epic, { start: now?.start ?? null, end: now?.end ?? null })
}

export async function addPhase(
  deps: Deps,
  actor: Account,
  epic: Ref,
  phase: { type: string; start: string; end: string },
): Promise<Phase> {
  assertPlans(actor)
  const { tracker, store } = deps
  await epicOf(tracker, epic)
  const { settings } = await settingsOf(store)
  const made = checked(settings, { id: crypto.randomUUID(), epic, ...phase })
  const own = (await store.roadmapPhases()).filter((p) => p.epic === epic)
  await writeSpan(tracker, epic, own, [...own, made])
  await store.savePhase(made)
  return made
}

export async function updatePhase(
  deps: Deps,
  actor: Account,
  id: string,
  patch: PhasePatch,
): Promise<Phase> {
  assertPlans(actor)
  const { tracker, store } = deps
  const all = await store.roadmapPhases()
  const was = all.find((p) => p.id === id)
  if (was === undefined) throw new NotFound(`there is no phase ${id}`)
  const { settings } = await settingsOf(store)
  const given = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined))
  const next = checked(settings, { ...was, ...given })
  const own = all.filter((p) => p.epic === was.epic)
  await writeSpan(
    tracker,
    was.epic,
    own,
    own.map((p) => (p.id === id ? next : p)),
  )
  await store.savePhase(next)
  return next
}

export async function deletePhase(deps: Deps, actor: Account, id: string): Promise<void> {
  assertPlans(actor)
  const { tracker, store } = deps
  const all = await store.roadmapPhases()
  const was = all.find((p) => p.id === id)
  if (was === undefined) throw new NotFound(`there is no phase ${id}`)
  const own = all.filter((p) => p.epic === was.epic)
  await writeSpan(
    tracker,
    was.epic,
    own,
    own.filter((p) => p.id !== id),
  )
  await store.deletePhase(id)
}

// The items under epics, finished ones included, whichever sprint they were done in. A tracker
// that cannot tell gives those on the board, and with a backlog those waiting in it or planned
// into a sprint: done items in a closed sprint are then left out.
async function itemsUnder(
  tracker: TrackerPort,
  workflow: Workflow,
  epics: readonly Ref[],
): Promise<WorkUnit[]> {
  const stations = workflow.statuses.map((s) => s.id)
  if (tracker.itemsUnder !== undefined)
    return epics.length === 0 ? [] : tracker.itemsUnder(epics, stations)
  const [listed, plan] = await Promise.all([
    tracker.list('item', stations),
    tracker.plan?.(workflow.roles.done),
  ])
  const found = new Map<Ref, WorkUnit>()
  for (const item of [...listed, ...(plan ?? []).flatMap((g) => g.items)])
    if (item.epic !== undefined && epics.includes(item.epic.ref)) found.set(item.ref, item)
  return [...found.values()]
}

// For opening an epic's row (D209).
export const epicItems = (
  tracker: TrackerPort,
  workflow: Workflow,
  ref: Ref,
): Promise<WorkUnit[]> => itemsUnder(tracker, workflow, [ref])

export interface EpicProgress {
  done: number
  total: number
}

// How many of each epic's items are done (D221); an epic without items is left out, and with
// no station for finished items there is nothing to count.
export async function epicProgress(
  tracker: TrackerPort,
  workflow: Workflow,
): Promise<Record<Ref, EpicProgress>> {
  const { done } = workflow.roles
  if (done === undefined) return {}
  const epics = ((await tracker.epics?.()) ?? []).map((e) => e.ref)
  const progress: Record<Ref, EpicProgress> = {}
  for (const item of await itemsUnder(tracker, workflow, epics)) {
    if (item.epic === undefined) continue
    const count = (progress[item.epic.ref] ??= { done: 0, total: 0 })
    count.total++
    if (item.status === done) count.done++
  }
  return progress
}
