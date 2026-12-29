<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { call, messageOf, sendJson, type Item } from '../api'
import {
  addDays,
  columns as axis,
  dayAt,
  gatherHolidays,
  groupDots,
  placeNames,
  overlaps,
  span,
  x as at,
  type Unit,
} from '../timeline'
import { isTyping, undoKey, undoSteps, type Step } from '../undo'
import { solidColour, tagColour } from '../palette'
import { toCsv, toHtml, toTsv } from '../roadmap-export'
import DoneCount from './DoneCount.vue'
import RoadmapSettings, { type Settings } from './RoadmapSettings.vue'
import SprintDates from './SprintDates.vue'

// The board's roadmap (D206, D208, D209): its epics in rows, grouped by category, each drawn as
// the phases it runs through on a week, month or quarter axis. An admin or a maintainer
// changes it right here; every change can be undone while the page stays open.
interface Phase {
  id: string
  epic: string
  type: string
  start: string
  end: string
}
interface Epic {
  ref: string
  title: string
  tag?: string
  category?: string
  phases: Phase[]
  // The span the tracker holds while the epic has no phases (R4), drawn with no type.
  span?: { start: string; end: string }
}
interface Roadmap {
  settings: Settings
  version?: number
  epics: Epic[]
  edits: boolean
  makesEpics: boolean
  // The tracker holds spans, tags and categories too, as Jira does (R4).
  synced: boolean
  // What the tracker refused while the roadmap was read.
  unsynced?: string
}

const props = defineProps<{
  // A station's display name, for the items under an epic.
  names: Record<string, string>
  colour: (status: string) => string
}>()
const emit = defineEmits<{ open: [item: Item] }>()
const toast = useToast()

const map = ref<Roadmap>()
const error = ref('')
async function load(): Promise<void> {
  try {
    map.value = await call<Roadmap>('/api/roadmap')
    error.value = ''
  } catch (e) {
    error.value = messageOf(e)
  }
}
// Read apart, so the roadmap is drawn without waiting for it; one that cannot be read is
// simply not shown (D221).
const progress = ref<Record<string, { done: number; total: number }>>({})
async function loadProgress(): Promise<void> {
  progress.value = await call<typeof progress.value>('/api/roadmap/progress').catch(() => ({}))
}
const doneIn = (epics: readonly Epic[]): { done: number; total: number } =>
  epics.reduce(
    (sum, e) => ({
      done: sum.done + (progress.value[e.ref]?.done ?? 0),
      total: sum.total + (progress.value[e.ref]?.total ?? 0),
    }),
    { done: 0, total: 0 },
  )
onMounted(() => {
  void load()
  void loadProgress()
})
const edits = computed(() => map.value?.edits === true)

// The unit is the reader's own, kept in this browser.
const UNIT_KEY = 'souzu.roadmapUnit'
const UNITS: { value: Unit; label: string }[] = [
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'quarter', label: 'Quarter' },
]
// A browser that refuses storage keeps the unit for the page only.
const stored = (): string | null => {
  try {
    return globalThis.localStorage?.getItem(UNIT_KEY) ?? null
  } catch {
    return null
  }
}
const unit = ref<Unit>(((v) => (v === 'month' || v === 'quarter' ? v : 'week'))(stored()))
watch(unit, (u) => {
  try {
    localStorage.setItem(UNIT_KEY, u)
  } catch {
    // Not kept.
  }
})

// The reader's own day, not UTC's.
const today = (() => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
})()

// How wide the axis has to be to reach the right edge: the box less the name column,
// which is narrower on a phone.
const frame = ref<HTMLElement>()
const corner = ref<HTMLElement>()
const room = ref(0)
const sized = new ResizeObserver(([entry]) => {
  room.value = Math.max(0, (entry?.contentRect.width ?? 0) - (corner.value?.offsetWidth ?? 256))
})
watch(frame, (el, was) => {
  if (was) sized.unobserve(was)
  if (el) sized.observe(el)
  showToday()
})
// On a phone the weeks before today fill the box: open at today, a little of what led to it left.
function showToday(): void {
  const el = frame.value
  const seen = (el?.clientWidth ?? 0) - (corner.value?.offsetWidth ?? 0)
  if (el && todayAt.value !== undefined && todayAt.value > seen)
    el.scrollLeft = todayAt.value - seen / 3
}
watch(unit, showToday, { flush: 'post' })
onBeforeUnmount(() => sized.disconnect())

const planned = computed(() =>
  (map.value?.epics ?? []).flatMap((e) => [
    ...e.phases.flatMap((p) => [p.start, p.end]),
    ...(e.span === undefined ? [] : [e.span.start, e.span.end]),
  ]),
)
const cols = computed(() => axis(today, planned.value, unit.value, room.value))
const width = computed(() => {
  const last = cols.value.at(-1)
  return last === undefined ? 0 : last.left + last.width
})
const todayCol = computed(() => cols.value.find((c) => c.start <= today && today <= c.end))
// The middle of today's own day, where its line runs: a month or a quarter column is too wide
// to say which day it is.
const todayAt = computed(() => {
  if (todayCol.value === undefined) return undefined
  const left = at(cols.value, today)
  return left + (at(cols.value, addDays(today, 1)) - left) / 2
})
// At least 3px, so a single day still shows on a quarter.
const holidays = computed(() =>
  (map.value?.settings.holidays ?? []).map((h) => {
    const { left, width } = span(cols.value, h.start, h.end)
    return { ...h, left, width: Math.max(3, width) }
  }),
)
type Holiday = (typeof holidays.value)[number]
// Too close to name each: under the narrowest name (24px) apart.
const holidayMarks = computed(() =>
  placeNames(gatherHolidays(holidays.value, 24), width.value, 10, 8),
)
const holidayDots = computed(() =>
  groupDots(
    holidayMarks.value.filter((h) => h.label === undefined),
    8,
  ),
)
const holidayText = (h: { name: string; start: string; end: string }) =>
  `${h.name} (${dayLabel(h.start)} – ${dayLabel(h.end)})`
// The holidays a mark stands for, one a line.
const holidayLines = (marks: readonly { members: Holiday[] }[]) =>
  marks.flatMap((m) => m.members).map(holidayText)

const typeOf = (id: string) => map.value?.settings.phaseTypes.find((t) => t.id === id)
const typeItems = computed(() =>
  (map.value?.settings.phaseTypes ?? []).map((t) => ({ label: t.name, value: t.id })),
)

interface Group {
  // '' is the epics in no category.
  id: string
  name: string
  epics: Epic[]
}
const groups = computed<Group[]>(() => {
  const m = map.value
  if (m === undefined) return []
  const named = m.settings.categories.map((c) => ({
    id: c.id,
    name: c.name,
    epics: m.epics.filter((e) => e.category === c.id),
  }))
  const none = m.epics.filter((e) => e.category === undefined)
  return [...named, ...(none.length > 0 ? [{ id: '', name: 'No category', epics: none }] : [])]
})

const counted = computed(() => typeOf(map.value?.settings.counted ?? ''))
// How many epics have a phase of the counted type in each column.
const atOnce = computed(() =>
  cols.value.map(
    (c) =>
      (map.value?.epics ?? []).filter((e) =>
        e.phases.some((p) => p.type === counted.value?.id && overlaps(p, c)),
      ).length,
  ),
)

const dayLabel = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })

// A phase made again by Undo or Redo (D209) comes back under a new id; later steps reach it
// through the ids it had.
const renamed = new Map<string, string>()
const idNow = (id: string): string => {
  let now = id
  while (renamed.has(now)) now = renamed.get(now) ?? now
  return now
}
const busy = ref(false)
async function run(task: () => Promise<unknown>): Promise<boolean> {
  busy.value = true
  try {
    await task()
    return true
  } catch (e) {
    toast.add({ title: messageOf(e), color: 'error' })
    return false
  } finally {
    await load()
    busy.value = false
  }
}
const steps = undoSteps(run)
const change = (first: () => Promise<unknown>, step: Step): Promise<void> =>
  steps.record(run(first).then((ok) => (ok ? step : undefined)))

const api = {
  addPhase: (p: Omit<Phase, 'id'>) => call<Phase>('/api/roadmap/phases', sendJson('POST', p)),
  patchPhase: (id: string, patch: Partial<Omit<Phase, 'id' | 'epic'>>) =>
    call<Phase>(`/api/roadmap/phases/${idNow(id)}`, sendJson('PATCH', patch)),
  deletePhase: (id: string) => call(`/api/roadmap/phases/${idNow(id)}`, { method: 'DELETE' }),
  place: (
    ref: string,
    patch: { tag?: string | null; category?: string | null; position?: number },
  ) => call(`/api/roadmap/epics/${encodeURIComponent(ref)}`, sendJson('PATCH', patch)),
  renameEpic: (ref: string, title: string) =>
    call(`/api/epics/${encodeURIComponent(ref)}`, sendJson('PATCH', { title })),
  renameCategory: (id: string, name: string) =>
    call(`/api/roadmap/categories/${id}`, sendJson('PATCH', { name })),
  moveCategory: (id: string, position: number) =>
    call(`/api/roadmap/categories/${id}`, sendJson('PATCH', { position })),
}

// Dragging a category by its handle over another one puts it before that one, or after it
// from its lower half; over the epics in no category, last. A line shows where it lands.
const carriedCategory = ref<string>()
const categoryLanding = ref<number>()
function hoverCategory(e: DragEvent, g: Group): void {
  if (carriedCategory.value === undefined) return
  e.preventDefault()
  const all = map.value?.settings.categories ?? []
  const at = all.findIndex((c) => c.id === g.id)
  if (at === -1) {
    categoryLanding.value = all.length
    return
  }
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  categoryLanding.value = at + (e.clientY > r.top + r.height / 2 ? 1 : 0)
}
function stopCarryingCategory(): void {
  carriedCategory.value = undefined
  categoryLanding.value = undefined
}
// Where a line shows: above the index-th category, or under the last.
// Just before or just after itself is where it already is: no line, and a drop there does
// nothing.
const categoryStays = () => {
  const from = (map.value?.settings.categories ?? []).findIndex(
    (c) => c.id === carriedCategory.value,
  )
  const to = categoryLanding.value
  return to === undefined || to === from || to === from + 1
}
const categoryLandsAt = (g: Group, below: boolean) => {
  const all = map.value?.settings.categories ?? []
  const at = all.findIndex((c) => c.id === g.id)
  if (categoryLanding.value === undefined || at === -1 || categoryStays()) return false
  return below
    ? at === all.length - 1 && categoryLanding.value === all.length
    : categoryLanding.value === at
}
async function dropCategory(): Promise<void> {
  const id = carriedCategory.value
  const landing = categoryLanding.value
  stopCarryingCategory()
  const from = map.value?.settings.categories.findIndex((c) => c.id === id) ?? -1
  if (id === undefined || landing === undefined || from === -1) return
  // Its own place is taken out before it goes back in.
  const to = from < landing ? landing - 1 : landing
  if (to === from) return
  await change(() => api.moveCategory(id, to), {
    undo: () => api.moveCategory(id, from),
    redo: () => api.moveCategory(id, to),
  })
}

// A phase of the first type over the days dragged across.
async function addPhase(epic: Epic, start: string, end: string): Promise<void> {
  const type = map.value?.settings.phaseTypes[0]?.id
  if (type === undefined) return
  const body = { epic: epic.ref, type, start, end }
  let id = ''
  await change(async () => (id = (await api.addPhase(body)).id), {
    undo: () => api.deletePhase(id),
    redo: async () => renamed.set(idNow(id), (await api.addPhase(body)).id),
  })
}
async function setPhase(p: Phase, patch: Partial<Omit<Phase, 'id' | 'epic'>>): Promise<void> {
  const before = Object.fromEntries(
    Object.keys(patch).map((k) => [k, p[k as keyof Phase]]),
  ) as typeof patch
  await change(() => api.patchPhase(p.id, patch), {
    undo: () => api.patchPhase(p.id, before),
    redo: () => api.patchPhase(p.id, patch),
  })
}
async function removePhase(p: Phase): Promise<void> {
  const { id, ...body } = p
  selected.value = undefined
  await change(() => api.deletePhase(id), {
    undo: async () => renamed.set(idNow(id), (await api.addPhase(body)).id),
    redo: () => api.deletePhase(id),
  })
}
// A tag picked from the list, or none.
async function setTag(epic: Epic, next: string | null): Promise<void> {
  const was = epic.tag ?? null
  if (next === was) return
  await change(() => api.place(epic.ref, { tag: next }), {
    undo: () => api.place(epic.ref, { tag: was }),
    redo: () => api.place(epic.ref, { tag: next }),
  })
}

// Selecting a phase brings its type, days and delete above the roadmap.
const selected = ref<Phase>()
// Giving the tracker's span a type makes it a phase over the same days. Not undone: undoing it
// would clear the span on the tracker too.
const spanTypes = (epic: Epic) =>
  (map.value?.settings.phaseTypes ?? []).map((t) => ({
    label: t.name,
    onSelect: async () => {
      if (epic.span === undefined) return
      try {
        await api.addPhase({ epic: epic.ref, type: t.id, ...epic.span })
        await load()
      } catch (e) {
        toast.add({ title: messageOf(e), color: 'error' })
      }
    },
  }))
const selectedDays = computed({
  get: () => ({ start: selected.value?.start ?? '', end: selected.value?.end ?? '' }),
  set: (d) => {
    const p = selected.value
    if (p === undefined || d.start === '' || d.end === '') return
    if (d.start !== p.start || d.end !== p.end) void setPhase(p, d)
  },
})
watch(map, (m) => {
  const id = selected.value?.id
  if (id === undefined) return
  selected.value = m?.epics.flatMap((e) => e.phases).find((p) => p.id === idNow(id))
})

// Dragging a phase moves it; its edges change where it starts or ends. Only the end of a drag
// writes; a press that hardly moved is a click, which selects it.
const drag = ref<{
  phase: Phase
  mode: 'move' | 'start' | 'end'
  x0: number
  start: string
  end: string
  moved: boolean
  still: boolean
}>()
// On a phone a finger scrolls the timeline and never edits on it: phases fill the box, so nearly
// every swipe starts on one. A tap still picks it, and the bar above changes its days.
const scrolls = (e: PointerEvent): boolean =>
  e.pointerType === 'touch' && !matchMedia('(min-width: 640px)').matches
function press(e: PointerEvent, phase: Phase, mode: 'move' | 'start' | 'end'): void {
  if (!edits.value || busy.value) return
  e.stopPropagation()
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  drag.value = {
    phase,
    mode,
    x0: e.clientX,
    start: phase.start,
    end: phase.end,
    moved: false,
    still: scrolls(e),
  }
}
function pull(e: PointerEvent): void {
  const d = drag.value
  if (d === undefined || d.still) return
  const dx = e.clientX - d.x0
  if (Math.abs(dx) >= 4) d.moved = true
  if (!d.moved) return
  const p = d.phase
  const c = cols.value
  if (d.mode === 'move') {
    const start = dayAt(c, at(c, p.start) + dx + 1)
    const shift = Math.round((Date.parse(start) - Date.parse(p.start)) / 86_400_000)
    d.start = start
    d.end = addDays(p.end, shift)
  } else if (d.mode === 'start') {
    const start = dayAt(c, at(c, p.start) + dx + 1)
    d.start = start > p.end ? p.end : start
  } else {
    const end = dayAt(c, at(c, addDays(p.end, 1)) + dx - 1)
    d.end = end < p.start ? p.start : end
  }
}
async function release(): Promise<void> {
  const d = drag.value
  if (d === undefined) return
  drag.value = undefined
  if (!d.moved) {
    selected.value = d.phase
    return
  }
  if (d.start !== d.phase.start || d.end !== d.phase.end)
    await setPhase(d.phase, { start: d.start, end: d.end })
}
const shown = (p: Phase) =>
  drag.value?.phase.id === p.id ? { start: drag.value.start, end: drag.value.end } : p
const box = (start: string, end: string) => {
  const s = span(cols.value, start, end)
  return { left: `${s.left}px`, width: `${s.width}px` }
}
// Pressing an empty spot of a row and dragging sketches a new phase over the days crossed,
// a dashed box until let go. A press that hardly moved adds nothing, so a stray click is safe.
const sketch = ref<{ epic: Epic; from: string; to: string; x0: number; moved: boolean }>()
const sketched = computed(() => {
  const s = sketch.value
  return s === undefined
    ? undefined
    : { start: s.from < s.to ? s.from : s.to, end: s.from < s.to ? s.to : s.from }
})
const dayUnder = (e: PointerEvent) =>
  dayAt(cols.value, e.clientX - (e.currentTarget as HTMLElement).getBoundingClientRect().left)
function sketchFrom(e: PointerEvent, epic: Epic): void {
  if (!edits.value || busy.value || e.target !== e.currentTarget) return
  selected.value = undefined
  if (scrolls(e)) return
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  const day = dayUnder(e)
  sketch.value = { epic, from: day, to: day, x0: e.clientX, moved: false }
}
function sketchTo(e: PointerEvent): void {
  const s = sketch.value
  if (s === undefined) return
  if (Math.abs(e.clientX - s.x0) >= 4) s.moved = true
  s.to = dayUnder(e)
}
async function sketchDone(): Promise<void> {
  const s = sketch.value
  const days = sketched.value
  sketch.value = undefined
  if (s?.moved !== true || days === undefined) return
  await addPhase(s.epic, days.start, days.end)
}

// Dragging an epic by its handle over another row puts it before that row, or after it from
// its lower half, in that row's category; over a category's header, first in it. A line shows
// where it lands. The positions of the whole category are written, and each epic's old place
// is what Undo puts back.
const carried = ref<string>()
// Where the epic carried would land: before the index-th epic of the group, or after its last.
const landing = ref<{ group: string; index: number }>()
function hover(e: DragEvent, group: Group, index: number, halves: boolean): void {
  if (carried.value === undefined) return
  e.preventDefault()
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const lower = halves && e.clientY > r.top + r.height / 2
  landing.value = { group: group.id, index: index + (lower ? 1 : 0) }
}
function stopCarrying(): void {
  carried.value = undefined
  landing.value = undefined
}
// Just before or just after itself in its own category is where it already is: no line.
const epicStays = () => {
  const to = landing.value
  const from = groups.value
    .find((g) => g.id === to?.group)
    ?.epics.findIndex((e) => e.ref === carried.value)
  return (
    to === undefined ||
    (from !== undefined && from !== -1 && (to.index === from || to.index === from + 1))
  )
}
const landsAt = (group: Group, index: number) =>
  !epicStays() && landing.value?.group === group.id && landing.value.index === index
async function drop(group: Group): Promise<void> {
  const ref = carried.value
  const index = landing.value?.group === group.id ? landing.value.index : 0
  stopCarrying()
  if (ref !== undefined) await moveEpic(ref, group, index)
}
async function moveEpic(ref: string, to: Group, index: number): Promise<void> {
  const was = new Map(
    groups.value.flatMap((g) => g.epics.map((e, i) => [e.ref, { category: g.id, position: i }])),
  )
  const order = to.epics.map((e) => e.ref)
  const from = order.indexOf(ref)
  let at = index
  if (from !== -1) {
    order.splice(from, 1)
    if (from < at) at--
  }
  order.splice(at, 0, ref)
  const toCategory = to.id === '' ? null : to.id
  const after = order.map((r, i) => [r, { category: toCategory, position: i }] as const)
  const back = order.map((r) => {
    const w = was.get(r)
    return [r, { category: w?.category ? w.category : null, position: w?.position ?? 0 }] as const
  })
  const write = (list: typeof after) => Promise.all(list.map(([r, p]) => api.place(r, p)))
  if (
    after.every(
      ([r, p]) =>
        was.get(r)?.position === p.position && (was.get(r)?.category || null) === p.category,
    )
  )
    return
  await change(() => write(after), { undo: () => write(back), redo: () => write(after) })
}

// Renaming in place: Enter or leaving the field keeps it, Escape does not.
const renaming = ref<{ kind: 'epic' | 'category'; id: string; name: string }>()
async function keepName(): Promise<void> {
  const r = renaming.value
  renaming.value = undefined
  if (r === undefined) return
  const name = r.name.trim()
  const was =
    r.kind === 'epic'
      ? map.value?.epics.find((e) => e.ref === r.id)?.title
      : map.value?.settings.categories.find((c) => c.id === r.id)?.name
  if (name === '' || was === undefined || name === was) return
  const rename = r.kind === 'epic' ? api.renameEpic : api.renameCategory
  await change(() => rename(r.id, name), {
    undo: () => rename(r.id, was),
    redo: () => rename(r.id, name),
  })
}

// Adding or deleting an epic or a category is not undone: a deleted epic's ref, or its issue
// closed on GitHub, does not come back.
const adding = ref<{ kind: 'epic' | 'category'; name: string }>()
async function add(): Promise<void> {
  const a = adding.value
  if (a === undefined || a.name.trim() === '') return
  adding.value = undefined
  await run(() =>
    a.kind === 'epic'
      ? call('/api/epics', sendJson('POST', { title: a.name }))
      : call('/api/roadmap/categories', sendJson('POST', { name: a.name })),
  )
}
const deleting = ref<{ kind: 'epic' | 'category'; id: string; name: string }>()
async function confirmDelete(): Promise<void> {
  const d = deleting.value
  deleting.value = undefined
  if (d === undefined) return
  await run(() =>
    call(
      d.kind === 'epic'
        ? `/api/epics/${encodeURIComponent(d.id)}`
        : `/api/roadmap/categories/${d.id}`,
      { method: 'DELETE' },
    ),
  )
}
const epicMenu = (epic: Epic) => [
  [
    {
      label: 'Rename',
      icon: 'i-lucide-pencil',
      onSelect: () => (renaming.value = { kind: 'epic' as const, id: epic.ref, name: epic.title }),
    },
    {
      label: 'Delete',
      icon: 'i-lucide-trash-2',
      color: 'error' as const,
      onSelect: () => (deleting.value = { kind: 'epic' as const, id: epic.ref, name: epic.title }),
    },
  ],
]
const tagMenu = (epic: Epic) => [
  (map.value?.settings.tags ?? []).map((t) => ({
    label: t,
    type: 'checkbox' as const,
    checked: epic.tag === t,
    onSelect: () => setTag(epic, t),
  })),
  [
    {
      label: 'No tag',
      type: 'checkbox' as const,
      checked: epic.tag === undefined,
      onSelect: () => setTag(epic, null),
    },
  ],
]
const categoryMenu = (g: Group) => {
  const all = map.value?.settings.categories ?? []
  const at = all.findIndex((c) => c.id === g.id)
  return [
    [
      {
        label: 'Rename',
        icon: 'i-lucide-pencil',
        onSelect: () => (renaming.value = { kind: 'category' as const, id: g.id, name: g.name }),
      },
      {
        label: 'Delete',
        icon: 'i-lucide-trash-2',
        color: 'error' as const,
        onSelect: () => (deleting.value = { kind: 'category' as const, id: g.id, name: g.name }),
      },
    ],
  ]
}

// Opening an epic lists the items under it, with no bars (D206).
const opened = ref<Set<string>>(new Set())
const itemsOf = ref<Record<string, Item[]>>({})
async function toggle(epic: Epic): Promise<void> {
  const next = new Set(opened.value)
  if (next.has(epic.ref)) next.delete(epic.ref)
  else {
    next.add(epic.ref)
    try {
      itemsOf.value = {
        ...itemsOf.value,
        [epic.ref]: await call<Item[]>(`/api/roadmap/epics/${encodeURIComponent(epic.ref)}/items`),
      }
    } catch (e) {
      toast.add({ title: messageOf(e), color: 'error' })
    }
  }
  opened.value = next
}

const settingsOpen = ref(false)

// Export (D210): what is on the page now, made into a file here, the unit picked included.
function download(name: string, type: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}
const exportItems = computed(() => {
  const m = map.value
  if (m === undefined) return []
  return [
    [
      {
        label: 'Download CSV',
        icon: 'i-lucide-file-spreadsheet',
        onSelect: () => download(`roadmap-${today}.csv`, 'text/csv;charset=utf-8', toCsv(m)),
      },
      {
        label: 'Copy as table',
        icon: 'i-lucide-clipboard-copy',
        onSelect: async () => {
          try {
            await navigator.clipboard.writeText(toTsv(m))
            toast.add({
              title: 'Copied',
              description: 'Paste it into Google Sheets or Excel: it splits into columns.',
              color: 'success',
            })
          } catch (e) {
            toast.add({ title: messageOf(e), color: 'error' })
          }
        },
      },
      {
        label: 'Export HTML',
        icon: 'i-lucide-file-code',
        onSelect: () =>
          download(
            `roadmap-${today}.html`,
            'text/html;charset=utf-8',
            toHtml(m, unit.value, today),
          ),
      },
    ],
  ]
})

// Cmd or Ctrl+Z undoes, with Shift redoes, with no buttons for either (D209); Delete or
// Backspace removes the selected phase.
function key(e: KeyboardEvent): void {
  if (!edits.value) return
  if (isTyping(e)) return
  const which = undoKey(e)
  if (which !== undefined) {
    e.preventDefault()
    void steps[which]()
  } else if ((e.key === 'Delete' || e.key === 'Backspace') && selected.value) {
    e.preventDefault()
    void removePhase(selected.value)
  } else if (e.key === 'Escape') selected.value = undefined
}
onMounted(() => window.addEventListener('keydown', key))
onBeforeUnmount(() => window.removeEventListener('keydown', key))
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col gap-4 pb-3">
    <div class="flex flex-wrap items-center gap-2 px-1">
      <h2 class="me-2 max-sm:me-auto text-lg font-semibold">Roadmap</h2>
      <template v-if="edits">
        <UPopover
          v-if="map?.makesEpics"
          :open="adding?.kind === 'epic'"
          @update:open="(o) => (adding = o ? { kind: 'epic', name: '' } : undefined)"
        >
          <UButton label="Epic" icon="i-lucide-plus" color="neutral" variant="outline" size="sm" />
          <template #content>
            <form v-if="adding" class="flex gap-2 p-2" @submit.prevent="add">
              <UInput
                v-model="adding.name"
                placeholder="Epic name"
                aria-label="New epic"
                autofocus
              />
              <UButton type="submit" label="Add" :disabled="adding.name.trim() === ''" />
            </form>
          </template>
        </UPopover>
        <UPopover
          :open="adding?.kind === 'category'"
          @update:open="(o) => (adding = o ? { kind: 'category', name: '' } : undefined)"
        >
          <UButton
            label="Category"
            icon="i-lucide-plus"
            color="neutral"
            variant="outline"
            size="sm"
          />
          <template #content>
            <form v-if="adding" class="flex gap-2 p-2" @submit.prevent="add">
              <UInput
                v-model="adding.name"
                placeholder="Category name"
                aria-label="New category"
                autofocus
              />
              <UButton type="submit" label="Add" :disabled="adding.name.trim() === ''" />
            </form>
          </template>
        </UPopover>
      </template>
      <span class="ms-auto flex items-center gap-2 max-sm:w-full">
        <UFieldGroup aria-label="Time unit" class="max-sm:me-auto">
          <UButton
            v-for="u in UNITS"
            :key="u.value"
            :label="u.label"
            :aria-pressed="unit === u.value"
            :variant="unit === u.value ? 'solid' : 'outline'"
            color="neutral"
            size="sm"
            @click="unit = u.value"
          />
        </UFieldGroup>
        <UDropdownMenu v-if="map" :items="exportItems" :content="{ align: 'end' }">
          <UButton
            label="Export"
            aria-label="Export"
            icon="i-lucide-download"
            trailing-icon="i-lucide-chevron-down"
            color="neutral"
            variant="outline"
            size="sm"
            :ui="{ label: 'max-sm:hidden' }"
          />
        </UDropdownMenu>
        <UButton
          v-if="edits && map"
          icon="i-lucide-settings-2"
          aria-label="Roadmap settings"
          color="neutral"
          variant="ghost"
          size="sm"
          @click="settingsOpen = true"
        />
      </span>
    </div>

    <UAlert v-if="error" color="error" variant="subtle" :title="error" />
    <p v-else-if="map === undefined" class="flex items-center gap-2 text-sm text-muted">
      <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />
      Loading the roadmap…
    </p>
    <p v-else-if="map.epics.length === 0" class="px-1 text-sm text-dimmed">
      {{
        map.makesEpics
          ? 'No epics yet. Add one with + Epic, or from a card’s detail.'
          : 'No epics yet.'
      }}
    </p>
    <UAlert
      v-if="map?.unsynced"
      icon="i-lucide-cloud-alert"
      color="warning"
      variant="subtle"
      title="The tracker did not take every date"
      :description="map.unsynced"
    />
    <UAlert
      v-if="map && map.epics.length > 0 && planned.length === 0"
      icon="i-lucide-sparkles"
      color="neutral"
      variant="subtle"
      title="Nothing is planned yet"
    >
      <template #description>
        <template v-if="edits">
          <span class="max-sm:hidden"
            >Drag across an empty stretch of an epic’s row to add a phase over those days, then drag
            it or its edges. The assistant at the bottom right can plan it too.</span
          >
          <!-- A finger scrolls the timeline, so nothing is drawn on it there. -->
          <span class="sm:hidden"
            >Plan it on a wider screen, or ask the assistant at the bottom right.</span
          >
        </template>
        <template v-else>An admin or a maintainer plans it here.</template>
      </template>
    </UAlert>

    <!-- The phase picked: its type, its days, and Delete. -->
    <div
      v-if="edits && selected"
      role="toolbar"
      aria-label="Selected phase"
      class="flex flex-wrap items-center gap-2 rounded-lg border border-default bg-elevated px-3 py-2"
    >
      <span class="text-sm text-muted">
        {{ map?.epics.find((e) => e.ref === selected?.epic)?.title }}
      </span>
      <USelect
        :model-value="selected.type"
        :items="typeItems"
        aria-label="Phase type"
        size="sm"
        class="w-36"
        @update:model-value="
          (t) => selected && t !== selected.type && setPhase(selected, { type: String(t) })
        "
      />
      <SprintDates v-model="selectedDays" name="Phase days" />
      <UButton
        label="Delete"
        icon="i-lucide-trash-2"
        color="error"
        variant="ghost"
        size="sm"
        @click="selected && removePhase(selected)"
      />
      <UButton
        icon="i-lucide-x"
        aria-label="Done with this phase"
        color="neutral"
        variant="ghost"
        size="sm"
        class="ms-auto"
        @click="selected = undefined"
      />
    </div>

    <!-- As tall as its rows, scrolling only once they outgrow the page. -->
    <section
      v-if="map && map.epics.length > 0"
      ref="frame"
      aria-label="Roadmap"
      class="scrollbar-always min-h-0 overflow-auto rounded-xl border border-default [--names:8.5rem] sm:[--names:16rem]"
    >
      <div class="relative" :style="{ width: `calc(var(--names) + ${width}px)` }">
        <!-- Holidays run the whole height, under the rows. -->
        <div
          class="pointer-events-none absolute inset-y-0 left-(--names)"
          :style="{ width: `${width}px` }"
        >
          <div
            v-for="h in holidays"
            :key="`${h.name}${h.start}`"
            class="holiday absolute inset-y-0"
            :style="{ left: `${h.left}px`, width: `${h.width}px` }"
          />
        </div>

        <div class="sticky top-0 z-20 flex border-b border-default bg-default">
          <div
            ref="corner"
            class="sticky left-0 z-10 w-(--names) shrink-0 border-e border-default bg-default px-3 py-2 text-xs font-medium text-muted"
          >
            Epic / Category
          </div>
          <div class="shrink-0" :style="{ width: `${width}px` }">
            <div class="relative h-8">
              <span
                v-for="c in cols"
                :key="c.start"
                class="absolute inset-y-0 flex items-center border-s border-default px-1.5 text-xs whitespace-nowrap"
                :class="c === todayCol ? 'font-semibold text-primary' : 'text-muted'"
                :style="{ left: `${c.left}px`, width: `${c.width}px` }"
              >
                {{ c.label }}
              </span>
            </div>
            <!-- Where the holidays fall and which day today is, named on hover. -->
            <div class="relative h-8" aria-label="Holidays and today">
              <!-- Named, centred on its days, as far as the next holiday leaves room. -->
              <template v-for="h in holidayMarks" :key="`${h.name}${h.left}`">
                <UTooltip v-if="h.label" :ui="{ content: 'h-auto' }">
                  <template #content>
                    <span class="flex flex-col">
                      <span v-for="line in holidayLines([h])" :key="line">{{ line }}</span>
                    </span>
                  </template>
                  <span
                    class="absolute bottom-0.5 truncate rounded-sm bg-slate-200 px-1 text-center text-[10px] leading-3.5 text-slate-700 dark:bg-slate-700 dark:text-slate-200"
                    :style="{ left: `${h.label.left}px`, width: `${h.label.width}px` }"
                  >
                    {{ h.name }}
                  </span>
                </UTooltip>
              </template>
              <!-- The rest a dot each, those touching as one that names them all. -->
              <UTooltip v-for="d in holidayDots" :key="`${d.middle}`" :ui="{ content: 'h-auto' }">
                <template #content>
                  <span class="flex flex-col">
                    <span v-for="line in holidayLines(d.members)" :key="line">{{ line }}</span>
                  </span>
                </template>
                <span
                  class="absolute bottom-1 size-2 -translate-x-1/2 rounded-full bg-slate-400 dark:bg-slate-500"
                  :style="{ left: `${d.middle}px` }"
                />
              </UTooltip>
              <span
                v-if="todayAt !== undefined"
                class="absolute top-0 -translate-x-1/2 rounded bg-primary px-1 text-[10px] leading-4 font-medium text-inverted"
                :style="{ left: `${todayAt}px` }"
              >
                Today
              </span>
            </div>
          </div>
        </div>

        <div
          v-for="group in groups"
          :key="group.id"
          role="group"
          :aria-label="group.name"
          class="relative"
          :class="carriedCategory === group.id ? 'opacity-50' : ''"
          @dragover="hoverCategory($event, group)"
          @drop.prevent="carriedCategory !== undefined && dropCategory()"
        >
          <div
            v-if="categoryLandsAt(group, false)"
            aria-hidden="true"
            class="pointer-events-none absolute inset-x-0 -top-px z-30 h-0.5 bg-primary"
          />
          <div
            v-if="categoryLandsAt(group, true)"
            aria-hidden="true"
            class="pointer-events-none absolute inset-x-0 -bottom-px z-30 h-0.5 bg-primary"
          />
          <div
            class="relative flex border-b border-default"
            @dragover="hover($event, group, 0, false)"
            @drop.prevent="drop(group)"
          >
            <div
              v-if="group.epics.length === 0 && landsAt(group, 0)"
              class="pointer-events-none absolute inset-x-0 -bottom-px z-30 h-0.5 bg-primary"
            />
            <div
              class="sticky left-0 z-10 -mb-px border-b border-default flex w-(--names) shrink-0 items-center gap-1 bg-elevated px-3 py-1"
            >
              <form
                v-if="renaming?.kind === 'category' && renaming.id === group.id"
                class="flex-1"
                @submit.prevent="keepName"
                @keydown.escape="renaming = undefined"
              >
                <UInput
                  v-model="renaming.name"
                  size="sm"
                  aria-label="Category name"
                  autofocus
                  class="w-full"
                  @blur="keepName"
                />
              </form>
              <template v-else>
                <span
                  v-if="edits && group.id !== ''"
                  draggable="true"
                  :aria-label="`Drag ${group.name}`"
                  class="-ms-2 flex cursor-grab text-dimmed max-sm:hidden hover:text-default"
                  @dragstart="carriedCategory = group.id"
                  @dragend="stopCarryingCategory"
                >
                  <UIcon name="i-lucide-grip-vertical" class="size-4" />
                </span>
                <span class="min-w-0 flex-1 truncate text-sm font-semibold">{{ group.name }}</span>
                <DoneCount class="max-sm:hidden" :of="group.name" v-bind="doneIn(group.epics)" />
                <UDropdownMenu
                  v-if="edits && group.id !== ''"
                  :items="categoryMenu(group)"
                  :content="{ align: 'end' }"
                >
                  <UButton
                    icon="i-lucide-ellipsis"
                    :aria-label="`More for ${group.name}`"
                    color="neutral"
                    variant="ghost"
                    size="xs"
                    class="max-sm:hidden"
                  />
                </UDropdownMenu>
              </template>
            </div>
            <div class="shrink-0 bg-elevated/60" :style="{ width: `${width}px` }" />
          </div>
          <template v-for="(epic, i) in group.epics" :key="epic.ref">
            <div
              role="row"
              :aria-label="epic.title"
              class="relative flex border-b border-default"
              :class="carried === epic.ref ? 'opacity-50' : ''"
              @dragover="hover($event, group, i, true)"
              @drop.prevent="drop(group)"
            >
              <div
                v-if="landsAt(group, i)"
                aria-hidden="true"
                class="pointer-events-none absolute inset-x-0 -top-px z-30 h-0.5 bg-primary"
              />
              <div
                v-if="i === group.epics.length - 1 && landsAt(group, i + 1)"
                aria-hidden="true"
                class="pointer-events-none absolute inset-x-0 -bottom-px z-30 h-0.5 bg-primary"
              />
              <div
                class="sticky left-0 z-10 -mb-px border-b border-default flex w-(--names) shrink-0 items-center gap-1 border-e bg-default py-1 ps-1 pe-2 max-sm:min-h-10"
              >
                <span
                  v-if="edits"
                  draggable="true"
                  :aria-label="`Drag ${epic.title}`"
                  class="flex cursor-grab text-dimmed max-sm:hidden hover:text-default"
                  @dragstart="carried = epic.ref"
                  @dragend="stopCarrying"
                >
                  <UIcon name="i-lucide-grip-vertical" class="size-4" />
                </span>
                <UButton
                  :icon="opened.has(epic.ref) ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
                  :aria-label="`${opened.has(epic.ref) ? 'Close' : 'Open'} ${epic.title}`"
                  :aria-expanded="opened.has(epic.ref)"
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  @click="toggle(epic)"
                />
                <form
                  v-if="renaming?.kind === 'epic' && renaming.id === epic.ref"
                  class="flex-1"
                  @submit.prevent="keepName"
                  @keydown.escape="renaming = undefined"
                >
                  <UInput
                    v-model="renaming.name"
                    size="sm"
                    aria-label="Epic name"
                    autofocus
                    class="w-full"
                    @blur="keepName"
                  />
                </form>
                <UTooltip v-else :text="`${epic.ref} ${epic.title}`" :delay-duration="100">
                  <span
                    class="min-w-0 flex-1 text-sm max-sm:line-clamp-2 max-sm:text-xs sm:truncate"
                    >{{ epic.title }}</span
                  >
                </UTooltip>
                <DoneCount class="max-sm:hidden" :of="epic.title" v-bind="doneIn([epic])" />
                <UDropdownMenu
                  v-if="edits && (map?.settings.tags.length ?? 0) > 0"
                  :items="tagMenu(epic)"
                  :content="{ align: 'end' }"
                >
                  <button
                    type="button"
                    :aria-label="`Tag of ${epic.title}: ${epic.tag ?? 'none'}`"
                    class="cursor-pointer max-sm:hidden"
                  >
                    <UBadge
                      :label="epic.tag ?? '—'"
                      color="neutral"
                      :variant="epic.tag ? 'soft' : 'outline'"
                      size="sm"
                      :class="
                        epic.tag ? tagColour(map?.settings.tags ?? [], epic.tag) : 'text-dimmed'
                      "
                    />
                  </button>
                </UDropdownMenu>
                <UBadge
                  v-else-if="epic.tag"
                  :label="epic.tag"
                  color="neutral"
                  variant="soft"
                  size="sm"
                  :class="['max-sm:hidden', tagColour(map?.settings.tags ?? [], epic.tag)]"
                />
                <UDropdownMenu
                  v-if="edits && map?.makesEpics"
                  :items="epicMenu(epic)"
                  :content="{ align: 'end' }"
                >
                  <UButton
                    icon="i-lucide-ellipsis"
                    :aria-label="`More for ${epic.title}`"
                    color="neutral"
                    variant="ghost"
                    size="xs"
                    class="max-sm:hidden"
                  />
                </UDropdownMenu>
              </div>
              <div
                class="relative h-9 shrink-0"
                :class="edits ? 'cursor-crosshair' : ''"
                :aria-label="`Timeline of ${epic.title}`"
                :style="{ width: `${width}px` }"
                @pointerdown="sketchFrom($event, epic)"
                @pointermove="sketchTo"
                @pointerup="sketchDone"
                @pointercancel="sketch = undefined"
              >
                <span
                  v-if="sketch?.epic.ref === epic.ref && sketch.moved && sketched"
                  aria-hidden="true"
                  class="pointer-events-none absolute top-1.5 bottom-1.5 rounded border-2 border-dashed border-primary bg-primary/15"
                  :style="box(sketched.start, sketched.end)"
                />
                <!-- The tracker's span of an epic with no phases: a phase once given a type. -->
                <UDropdownMenu
                  v-if="epic.span && epic.phases.length === 0"
                  :items="spanTypes(epic)"
                  :disabled="!edits"
                  :content="{ align: 'end' }"
                >
                  <button
                    type="button"
                    :aria-label="`Span set on the tracker ${dayLabel(epic.span.start)} – ${dayLabel(epic.span.end)}`"
                    :title="
                      edits
                        ? 'Set on the tracker. Pick a type to make it a phase.'
                        : 'Set on the tracker, with no phase type yet.'
                    "
                    class="absolute top-1.5 bottom-1.5 flex items-center overflow-hidden rounded border-2 border-dashed border-neutral-400 bg-neutral-400/15 px-1.5 text-xs whitespace-nowrap text-muted"
                    :style="box(epic.span.start, epic.span.end)"
                  >
                    No type
                  </button>
                </UDropdownMenu>
                <!-- The browser's own tooltip on purpose: it stays away while a bar is dragged. -->
                <span
                  v-for="p in epic.phases"
                  :key="p.id"
                  role="img"
                  :aria-label="`${typeOf(p.type)?.name ?? p.type} ${dayLabel(shown(p).start)} – ${dayLabel(shown(p).end)}`"
                  :title="`${typeOf(p.type)?.name ?? p.type}: ${dayLabel(shown(p).start)} – ${dayLabel(shown(p).end)}`"
                  class="absolute top-1.5 bottom-1.5 flex touch-none items-center max-sm:touch-auto overflow-hidden rounded px-1.5 text-xs font-medium whitespace-nowrap select-none"
                  :class="[
                    solidColour(typeOf(p.type)?.colour ?? ''),
                    edits ? 'cursor-grab active:cursor-grabbing' : '',
                    selected?.id === p.id
                      ? 'ring-2 ring-offset-1 ring-(--ui-text-highlighted)'
                      : '',
                  ]"
                  :style="box(shown(p).start, shown(p).end)"
                  @pointerdown="press($event, p, 'move')"
                  @pointermove="pull"
                  @pointerup="release"
                  @pointercancel="drag = undefined"
                >
                  <span
                    v-if="edits"
                    class="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize"
                    @pointerdown="press($event, p, 'start')"
                    @pointermove="pull"
                    @pointerup="release"
                  />
                  <!-- Cut inside the padding, so a short phase keeps its edge. -->
                  <span class="min-w-0 overflow-hidden">{{ typeOf(p.type)?.name ?? p.type }}</span>
                  <span
                    v-if="edits"
                    class="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize"
                    @pointerdown="press($event, p, 'end')"
                    @pointermove="pull"
                    @pointerup="release"
                  />
                </span>
              </div>
            </div>
            <template v-if="opened.has(epic.ref)">
              <div
                v-if="(itemsOf[epic.ref] ?? []).length === 0"
                class="flex border-b border-default"
              >
                <p
                  class="sticky left-0 z-10 -mb-px border-b border-default w-64 shrink-0 border-e bg-default py-1.5 ps-12 text-xs text-dimmed max-sm:ps-3"
                >
                  No items under it.
                </p>
              </div>
              <div
                v-for="item in itemsOf[epic.ref] ?? []"
                :key="item.ref"
                class="flex border-b border-default"
              >
                <button
                  type="button"
                  class="sticky left-0 z-10 -mb-px border-b border-default flex w-64 shrink-0 items-center gap-2 border-e bg-default py-1 ps-12 pe-2 text-start max-sm:ps-3 hover:bg-elevated"
                  @click="emit('open', item)"
                >
                  <span class="shrink-0 text-xs text-dimmed">{{ item.ref }}</span>
                  <span class="min-w-0 flex-1 truncate text-xs">{{ item.title }}</span>
                  <span :class="['shrink-0 rounded px-1.5 text-xs', props.colour(item.status)]">
                    {{ props.names[item.status] ?? item.status }}
                  </span>
                </button>
              </div>
            </template>
          </template>
        </div>

        <!-- Today's line runs over the bars, under the sticky header and names: those cover the
             border below their row too (-mb-px), or the line shows through it. -->
        <div
          v-if="todayAt !== undefined"
          class="pointer-events-none absolute inset-y-0 z-[5] w-0.5 -translate-x-1/2 bg-primary"
          :style="{ left: `calc(var(--names) + ${todayAt}px)` }"
        />

        <div
          v-if="counted"
          role="row"
          :aria-label="`${counted.name} at once`"
          class="sticky bottom-0 z-20 flex border-t border-default bg-default"
        >
          <div
            class="sticky left-0 z-10 w-(--names) shrink-0 border-e border-default bg-default px-3 py-1.5 text-xs font-medium text-muted"
          >
            {{ counted.name }} at once
          </div>
          <div class="relative h-8 shrink-0" :style="{ width: `${width}px` }">
            <span
              v-for="(n, i) in atOnce"
              :key="cols[i]?.start"
              role="cell"
              :aria-label="`${cols[i]?.label}: ${n}`"
              class="absolute inset-y-0 flex items-center justify-center text-xs tabular-nums"
              :class="n === 0 ? 'text-dimmed' : 'font-semibold'"
              :style="{ left: `${cols[i]?.left}px`, width: `${cols[i]?.width}px` }"
            >
              {{ n }}
            </span>
          </div>
        </div>
      </div>
    </section>
    <p v-if="holidays.length > 0" class="px-1 text-xs text-muted">
      Holidays:
      <span v-for="(h, i) in holidays" :key="`${h.name}${h.start}`">
        {{ i > 0 ? ' · ' : '' }}{{ h.name }} ({{ dayLabel(h.start) }} – {{ dayLabel(h.end) }})
      </span>
    </p>

    <RoadmapSettings
      v-if="map"
      v-model:open="settingsOpen"
      :settings="map.settings"
      :version="map.version"
      @saved="load"
    />
    <UModal
      :open="deleting !== undefined"
      :title="`Delete ${deleting?.name ?? ''}?`"
      :description="
        deleting?.kind === 'epic'
          ? 'Its phases go with it, and its items are left under no epic. This can’t be undone.'
          : 'Its epics are left in no category. This can’t be undone.'
      "
      @update:open="(o) => !o && (deleting = undefined)"
    >
      <template #footer>
        <span class="ms-auto flex gap-2">
          <UButton label="Cancel" color="neutral" variant="ghost" @click="deleting = undefined" />
          <UButton label="Delete" color="error" @click="confirmDelete" />
        </span>
      </template>
    </UModal>
  </div>
</template>

<style scoped>
.holiday {
  background: repeating-linear-gradient(
    -45deg,
    color-mix(in oklab, var(--color-slate-400) 35%, transparent) 0 2px,
    transparent 2px 7px
  );
}
</style>
