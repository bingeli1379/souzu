<script setup lang="ts">
import {
  matchStatuses,
  shareStatuses,
  defaultStationName,
  DISPATCH_OUTCOMES,
  ENGINE_OUTCOMES,
  freeColour,
  REQUIRED_OUTCOMES,
  STATION_COLOURS,
  stationColours,
  TASK_STATUS_DISPLAY,
  TASK_STATUSES,
} from '@souzu/core'
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import { ApiError, call, currentBoard, messageOf, sendJson, type Board } from '../api'
import ColourPicker from './ColourPicker.vue'
import PromptInput from './PromptInput.vue'

const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ saved: [] }>()

interface StationDraft {
  id: string
  name: string
  // '' while no tracker status is picked; only a tracker with a fixed set has one.
  key: string
  person: boolean
  colour: string
  // Empty: its cards are never flagged (D219).
  staleAfterDays: number | null
  outcomes: string[]
  // Set while the id still follows the name, which it does until a station is first saved.
  fresh?: boolean
  // The id the rules, buttons and roles point at. It follows id only while id is filled in
  // and no other status has it, so typing through a blank or a clash loses no reference.
  linked: string
}

interface RuleDraft {
  id: string
  watch: string
  claim: string
  agent: string
  dispatch: boolean
  // null: the file's defaultMaxAttempts.
  maxAttempts: number | null
  session: 'fresh' | 'per-item'
  // Outcome name -> station, '' for unset.
  outcomes: Record<string, string>
  prompt: string
  // Over the agent's own, '' for the agent's (D195).
  model: string
  effort: string
}

// What a rule on an agent may set over its own, from its runner's form (D195).
interface RuleOverride {
  value?: string
  choices: { value: string; label: string }[]
  custom: boolean
}
type Overrides = Partial<Record<'model' | 'effort', RuleOverride>>

interface SettingChange {
  text: string
  // A prompt's text before and after, '' for its default.
  before?: string
  after?: string
}

interface SavedVersion {
  version: number
  flow: Record<string, unknown>
  savedBy: string
  savedAt: string
  changes: SettingChange[]
}

interface TrackerStatus {
  key: string
  name: string
  column?: string
  aliases?: string[]
  // Item types that cannot be in it (D225).
  missingOn?: string[]
}

interface FlowResponse {
  version?: number
  flow: Record<string, unknown>
  agents: string[]
  // What a rule with no attempts of its own gets, from the config file.
  defaultMaxAttempts: number
  // What a new rule can start from (D109).
  templates: RuleTemplate[]
  // null: the tracker takes any key, and a station is keyed by its id.
  trackerStatuses: { item: TrackerStatus[]; task: TrackerStatus[] } | null
  // Whether the stations can be pushed to the tracker's own statuses (D135).
  canPush?: boolean
}

// What the start prints about the saved flow against the tracker (D95, D142).
interface TrackerFinding {
  level: 'error' | 'warning'
  message: string
  // Pushing the statuses to the tracker puts it right (D159).
  pushFixes?: boolean
}

// What pushing the stations does to the tracker, or did (D135).
interface StatusPush {
  added: { name: string; key?: string }[]
  keys: { kind: 'item' | 'task'; id: string; key: string }[]
  left: TrackerStatus[]
  ordered?: boolean
}

interface RuleTemplate {
  id: string
  label: string
  hint: string
  prompt: string
  outcomes: string[]
  session: 'fresh' | 'per-item'
  dispatch: boolean
}
// The outcomes souzu knows, as a person reads them. One a rule adds shows its own name.
const OUTCOME_TEXT: Record<string, { label: string; hint: string }> = {
  succeeded: { label: 'Done', hint: 'The agent finished the job' },
  blocked_manual: { label: 'Only manual tasks left', hint: 'Waiting for a person to do them' },
  needs_input: { label: 'Needs an answer', hint: 'The agent asked a person something' },
  failed: { label: 'Failed', hint: 'Something went wrong' },
  max_attempts: { label: 'Gave up', hint: 'Tried too many times' },
}
const outcomeLabel = (name: string): string =>
  OUTCOME_TEXT[name]?.label ?? name.charAt(0).toUpperCase() + name.slice(1).replaceAll('_', ' ')

// A select option cannot be the empty string (Reka UI throws), and no station id or Jira
// status id is ever this.
const NONE = '_'

const loaded = ref<FlowResponse>()
// Undefined while the tracker is being checked.
const findings = ref<TrackerFinding[]>()
const error = ref('')
// Each agent's skills, for the prompt box to complete (D126). Empty when they cannot be read:
// the box still takes any text.
const skills = ref<Record<string, { name: string; description: string }[]>>({})
const saving = ref(false)
const stations = ref<StationDraft[]>([])
const entry = ref('')
const failure = ref('')
// Where finished items are; NO_DONE when no station is (D120).
const NO_DONE = '_none'
const done = ref(NO_DONE)
// Where an item in a tracker status no station has shows up; AT_ENTRY: where new items start
// (D134).
const AT_ENTRY = '_entry'
const unmapped = ref(AT_ENTRY)
const taskKeys = ref<Record<string, string>>({})
const hold = ref('hold')
const rules = ref<RuleDraft[]>([])

// Each agent's overrides, asked once per agent, and again per listed model: the effort levels
// follow the model. A model typed in is asked nothing, since only a listed one has levels of its
// own; so each keystroke neither asks again nor drops the row while an answer is on its way.
const overrides = ref<Record<string, Overrides>>({})
const asked = new Set<string>()
const agentKey = (r: RuleDraft): string => `${r.agent}\u0000`
const overrideKey = (r: RuleDraft): string => {
  const model = r.model.trim()
  const listed = overrides.value[agentKey(r)]?.model?.choices.some((c) => c.value === model)
  return listed === true ? `${agentKey(r)}${model}` : agentKey(r)
}
const overridesOf = (r: RuleDraft): Overrides | undefined =>
  overrides.value[overrideKey(r)] ?? overrides.value[agentKey(r)]
watch(
  () => rules.value.flatMap((r) => [agentKey(r), overrideKey(r)]),
  (keys) => {
    for (const key of new Set(keys)) {
      const [agent = '', model = ''] = key.split('\u0000')
      if (agent === '' || asked.has(key)) continue
      asked.add(key)
      const query = model === '' ? '' : `?model=${encodeURIComponent(model)}`
      call<Overrides>(`/api/agents/${encodeURIComponent(agent)}/overrides${query}`)
        .then((o) => (overrides.value[key] = o))
        // Asked again next time it is needed.
        .catch(() => asked.delete(key))
    }
  },
)
// The agent's own, picked to type one in, or one the list does not have.
const CUSTOM = '\u0000custom'
const typingOverride = ref(new Set<string>())
const overrideItems = (o: RuleOverride): { value: string; label: string }[] => [
  { value: NONE, label: `The agent's: ${o.value ?? 'the CLI default'}` },
  ...o.choices,
  ...(o.custom ? [{ value: CUSTOM, label: 'Custom…' }] : []),
]
const typedOverride = (i: number, key: 'model' | 'effort', r: RuleDraft, o: RuleOverride) =>
  o.custom &&
  (typingOverride.value.has(`${i}:${key}`) ||
    (r[key] !== '' && !o.choices.some((c) => c.value === r[key])))
function pickOverride(i: number, key: 'model' | 'effort', r: RuleDraft, v: unknown): void {
  if (v === CUSTOM) {
    typingOverride.value.add(`${i}:${key}`)
    return
  }
  typingOverride.value.delete(`${i}:${key}`)
  r[key] = v === NONE ? '' : String(v)
}
// One draft name per rule for an outcome of its own.
const newOutcome = ref<Record<number, string>>({})
const toast = useToast()
// W4b: the saves so far, newest first, shown instead of the form while looked at.
const view = ref<'form' | 'history' | 'apply'>('form')
// D155: the other boards this person sees, and what differs from the one picked.
interface FlowPick {
  id: string
  text: string
  details: { text: string }[]
}
const otherBoards = ref<Board[]>([])
const from = ref<Board>()
const picks = ref<FlowPick[]>()
const chosen = ref<string[]>([])
// The board whose parts are in the form, until it is saved or the form reloaded.
const takenFrom = ref<string>()
const history = ref<SavedVersion[]>()
// The version put back in the form, until it is saved or the form reloaded.
const restored = ref<number>()

const kebab = (text: string): string =>
  text
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

const stationItems = computed(() =>
  stations.value.filter((s) => s.id !== '').map((s) => ({ label: s.name || s.id, value: s.id })),
)
// A status reads as the board column people in the tracker know it by, with its own name when
// the column holds more than one.
function statusItems(list: TrackerStatus[]): { label: string; value: string }[] {
  const shared = (column: string) => list.filter((t) => t.column === column).length > 1
  return list.map((s) => {
    const name =
      s.column === undefined ? s.name : shared(s.column) ? `${s.column} · ${s.name}` : s.column
    return {
      label: s.missingOn === undefined ? name : `${name} (not on ${s.missingOn.join(', ')})`,
      value: s.key,
    }
  })
}
const trackerItems = computed(() => statusItems(loaded.value?.trackerStatuses?.item ?? []))
// The tracker's statuses no station is keyed to yet, in the tracker's own order (D134).
const missingStatuses = computed(() =>
  (loaded.value?.trackerStatuses?.item ?? []).filter(
    (t) => !stations.value.some((s) => s.key === t.key),
  ),
)
// A key the tracker does not hold shows as an empty select, so it is named at its field:
// otherwise the board's "not matched" banner leads to a page with nothing marked on it.
const unheld = (kind: 'item' | 'task', key: string | undefined): string | false => {
  const held = loaded.value?.trackerStatuses?.[kind]
  if (held === undefined || key === undefined || key === '' || held.some((t) => t.key === key))
    return false
  return `${key} is not a status in the tracker: pick one`
}
// Stations and task statuses the tracker's do not match yet; a task status left Not used is fine.
const lost = computed(() => {
  const held = loaded.value?.trackerStatuses
  if (!held) return { item: [], task: [] }
  return {
    item: stations.value
      .filter((s) => s.id !== '' && !held.item.some((t) => t.key === s.key))
      .map((s) => s.id),
    task: TASK_STATUSES.filter(
      (s) => (taskKeys.value[s] ?? '') !== '' && unheld('task', taskKeys.value[s]) !== false,
    ),
  }
})
// By name, and what has none beside its neighbour in the flow (D224): a draft to look over.
function matchRest(): void {
  const held = loaded.value?.trackerStatuses
  if (!held) return
  const fill = (
    all: { id: string; name: string; key: string }[],
    missing: readonly string[],
    list: TrackerStatus[],
  ): Record<string, string> =>
    shareStatuses(
      all.map((s) => s.id),
      {
        ...Object.fromEntries(all.filter((s) => !missing.includes(s.id)).map((s) => [s.id, s.key])),
        ...matchStatuses(
          all.filter((s) => missing.includes(s.id)),
          list,
        ),
      },
    )
  const { item, task } = lost.value
  const items = fill(stations.value, item, held.item)
  for (const s of stations.value) if (item.includes(s.id)) s.key = items[s.id] ?? s.key
  const tasks = fill(
    TASK_STATUSES.filter((s) => (taskKeys.value[s] ?? '') !== '').map((id) => ({
      id,
      name: TASK_STATUS_DISPLAY[id] ?? id,
      key: taskKeys.value[id] ?? '',
    })),
    task,
    held.task,
  )
  for (const id of task) taskKeys.value[id] = tasks[id] ?? ''
  const watched = stations.value.filter((s) => rules.value.some((r) => r.watch === s.id))
  toast.add({
    title: 'Every status is matched: look them over, then save',
    ...(watched.length === 0
      ? {}
      : {
          description: `Once saved, agents start on the cards in ${watched.map((s) => s.name || s.id).join(', ')}.`,
        }),
    color: 'warning',
    duration: 0,
  })
}
const taskTrackerItems = computed(() => [
  { label: 'Not used', value: NONE },
  ...statusItems(loaded.value?.trackerStatuses?.task ?? []),
])
const failureName = computed(
  () => stations.value.find((s) => s.id === failure.value)?.name ?? failure.value,
)

function fromFlow(res: FlowResponse): void {
  const flow = res.flow as {
    workflow: {
      statuses: {
        id: string
        name?: string
        key?: string
        handledBy?: string
        colour?: string
        staleAfterDays?: number
        outcomes?: string[]
      }[]
      roles: { entry: string; failure: string; done?: string; unmapped?: string }
      taskStatuses?: Record<string, string>
    }
    rules?: (Omit<
      RuleDraft,
      'claim' | 'prompt' | 'session' | 'maxAttempts' | 'dispatch' | 'model' | 'effort'
    > & {
      model?: string
      effort?: string
      dispatch?: boolean
      maxAttempts?: number
      claim?: string
      prompt?: string
      session?: RuleDraft['session']
    })[]
    labels?: { hold?: string }
  }
  // A station saved before stations had colours shows the one the board gives it (D217).
  const colours = stationColours(flow.workflow.statuses)
  stations.value = flow.workflow.statuses.map((s, i) => ({
    id: s.id,
    name: s.name ?? defaultStationName(s.id),
    key: s.key ?? '',
    person: s.handledBy === 'person',
    colour: colours[i] ?? 'red',
    staleAfterDays: s.staleAfterDays ?? null,
    outcomes: [...(s.outcomes ?? [])],
    linked: s.id,
  }))
  entry.value = flow.workflow.roles.entry
  failure.value = flow.workflow.roles.failure
  done.value = flow.workflow.roles.done ?? NO_DONE
  unmapped.value = flow.workflow.roles.unmapped ?? AT_ENTRY
  taskKeys.value = Object.fromEntries(
    TASK_STATUSES.map((s) => [s, flow.workflow.taskStatuses?.[s] ?? '']),
  )
  hold.value = flow.labels?.hold ?? 'hold'
  rules.value = (flow.rules ?? []).map((r) => ({
    ...r,
    claim: r.claim ?? '',
    dispatch: r.dispatch ?? false,
    maxAttempts: r.maxAttempts ?? null,
    prompt: r.prompt ?? '',
    session: r.session ?? 'fresh',
    outcomes: { ...r.outcomes },
    model: r.model ?? '',
    effort: r.effort ?? '',
  }))
  newOutcome.value = {}
}

async function load(): Promise<void> {
  try {
    const res = await call<FlowResponse>('/api/flow')
    skills.value = await call<typeof skills.value>('/api/agents/skills').catch(() => ({}))
    // An agent may have changed since the page was last open.
    overrides.value = {}
    asked.clear()
    loaded.value = res
    fromFlow(res)
    // Opened on a mapping the tracker lacks, land on the first field marked wrong.
    void nextTick(() =>
      document
        .querySelector('[role="dialog"] [aria-invalid="true"]')
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
    )
    restored.value = undefined
    takenFrom.value = undefined
    otherBoards.value = (await call<{ boards: Board[] }>('/api/boards')).boards.filter(
      (b) => b.id !== currentBoard(),
    )
    error.value = ''
  } catch (e) {
    error.value = messageOf(e)
  }
}

async function check(): Promise<void> {
  findings.value = undefined
  try {
    findings.value = (await call<{ findings: TrackerFinding[] }>('/api/flow/check')).findings
  } catch (e) {
    findings.value = [{ level: 'error', message: messageOf(e) }]
  }
}

watch(open, (isOpen) => {
  if (!isOpen) return
  // What was loaded last time could be stale; show nothing until this load answers.
  loaded.value = undefined
  error.value = ''
  view.value = 'form'
  void load()
  void check()
})

async function showHistory(): Promise<void> {
  view.value = 'history'
  history.value = undefined
  try {
    history.value = (await call<{ versions: SavedVersion[] }>('/api/flow/history')).versions
  } catch (e) {
    view.value = 'form'
    toast.add({ title: messageOf(e), color: 'error' })
  }
}

// Against what is in the form now, so a part already taken shows as no difference.
async function compare(board: Board): Promise<void> {
  from.value = board
  picks.value = undefined
  try {
    picks.value = (
      await call<{ picks: FlowPick[] }>(
        '/api/flow/compare',
        sendJson('POST', { from: board.id, flow: toFlow() }),
      )
    ).picks
    chosen.value = picks.value.map((p) => p.id)
  } catch (e) {
    toast.add({ title: messageOf(e), color: 'error' })
  }
}

// Into the form only, as a restored version is: saving it is an ordinary save.
async function take(): Promise<void> {
  if (!loaded.value || from.value === undefined) return
  try {
    const res = await call<{ flow: FlowResponse['flow'] }>(
      '/api/flow/apply',
      sendJson('POST', { from: from.value.id, flow: toFlow(), picks: chosen.value }),
    )
    fromFlow({ ...loaded.value, flow: res.flow })
    takenFrom.value = from.value.name
    view.value = 'form'
  } catch (e) {
    toast.add({ title: messageOf(e), color: 'error' })
  }
}

// Into the form only: saving it is an ordinary save, checked like any other, as a new version.
function restore(saved: SavedVersion): void {
  if (!loaded.value) return
  fromFlow({ ...loaded.value, flow: saved.flow })
  restored.value = saved.version
  view.value = 'form'
}

// Back to the shape the server checks: what is left at its default is left out.
function toFlow(): unknown {
  const keyed = loaded.value?.trackerStatuses !== null
  return {
    workflow: {
      statuses: stations.value.map((s) => ({
        id: s.id,
        name: s.name,
        ...(keyed && s.key !== '' ? { key: s.key } : {}),
        ...(s.person ? { handledBy: 'person' } : {}),
        colour: s.colour,
        ...(s.staleAfterDays == null ? {} : { staleAfterDays: s.staleAfterDays }),
        outcomes: s.outcomes,
      })),
      roles: {
        entry: entry.value,
        failure: failure.value,
        ...(done.value === NO_DONE ? {} : { done: done.value }),
        ...(keyed && unmapped.value !== AT_ENTRY ? { unmapped: unmapped.value } : {}),
      },
      taskStatuses: Object.fromEntries(
        Object.entries(
          keyed ? taskKeys.value : Object.fromEntries(TASK_STATUSES.map((s) => [s, s])),
        ).filter(([, key]) => key !== ''),
      ),
    },
    rules: rules.value.map((r) => ({
      id: r.id,
      watch: r.watch,
      ...(r.claim === '' ? {} : { claim: r.claim }),
      agent: r.agent,
      ...(r.dispatch ? { dispatch: true } : {}),
      ...(r.maxAttempts === null ? {} : { maxAttempts: r.maxAttempts }),
      ...(r.session === 'fresh' ? {} : { session: r.session }),
      outcomes: Object.fromEntries(Object.entries(r.outcomes).filter(([, to]) => to !== '')),
      ...(r.prompt.trim() === '' ? {} : { prompt: r.prompt }),
      ...(r.model.trim() === '' ? {} : { model: r.model.trim() }),
      ...(r.effort.trim() === '' ? {} : { effort: r.effort.trim() }),
    })),
    labels: { hold: hold.value },
  }
}

async function save(): Promise<void> {
  saving.value = true
  try {
    const version = loaded.value?.version
    await call(
      '/api/flow',
      sendJson('PUT', { ...(version === undefined ? {} : { version }), flow: toFlow() }),
    )
    toast.add({ title: 'Saved: the engine follows it from its next round', color: 'success' })
    open.value = false
    emit('saved')
  } catch (e) {
    if (e instanceof ApiError && e.status === 409)
      toast.add({
        title: 'Someone else saved the settings meanwhile',
        description: 'Reload to see theirs; what you changed here is not kept.',
        color: 'error',
        actions: [{ label: 'Reload', onClick: () => void load() }],
      })
    else toast.add({ title: messageOf(e), color: 'error' })
  } finally {
    saving.value = false
  }
}

const repeated = (ids: string[]): Set<string> =>
  new Set(ids.filter((id, i) => id !== '' && ids.indexOf(id) !== i))
const repeatedStations = computed(() => repeated(stations.value.map((s) => s.id)))
const repeatedRules = computed(() => repeated(rules.value.map((r) => r.id)))
const clashes = computed(() => repeatedStations.value.size + repeatedRules.value.size > 0)

// Everything pointing at the station moves with its id.
function setId(station: StationDraft, id: string): void {
  station.id = id
  const from = station.linked
  if (id === '' || id === from || stations.value.some((s) => s !== station && s.id === id)) return
  station.linked = id
  if (from === '') return
  const swap = (v: string): string => (v === from ? id : v)
  for (const s of stations.value) s.outcomes = s.outcomes.map(swap)
  entry.value = swap(entry.value)
  failure.value = swap(failure.value)
  done.value = swap(done.value)
  unmapped.value = swap(unmapped.value)
  for (const r of rules.value) {
    r.watch = swap(r.watch)
    r.claim = swap(r.claim)
    for (const [name, to] of Object.entries(r.outcomes)) r.outcomes[name] = swap(to)
  }
}

function rename(station: StationDraft, name: string): void {
  station.name = name
  if (station.fresh) setId(station, kebab(name))
}

function addStation(): void {
  stations.value.push({
    id: '',
    name: '',
    key: '',
    person: false,
    colour: freeColour(stations.value.map((s) => s.colour)),
    staleAfterDays: null,
    outcomes: [],
    fresh: true,
    linked: '',
  })
}

// One station per tracker status none has yet, each after the last station whose status the
// tracker lists earlier, so the stations keep the tracker's order (D134).
function addFromTracker(): void {
  const order = (loaded.value?.trackerStatuses?.item ?? []).map((t) => t.key)
  for (const status of missingStatuses.value) {
    let id = kebab(status.name) || `status-${status.key}`
    while (stations.value.some((s) => s.id === id)) id = `${id}-${status.key}`
    const at = order.indexOf(status.key)
    let index = 0
    stations.value.forEach((s, i) => {
      const placed = order.indexOf(s.key)
      if (placed !== -1 && placed < at) index = i + 1
    })
    stations.value.splice(index, 0, {
      id,
      name: status.name,
      key: status.key,
      person: false,
      colour: freeColour(stations.value.map((s) => s.colour)),
      staleAfterDays: null,
      outcomes: [],
      linked: id,
    })
  }
}

// Shown before anything changes in the tracker; cleared once it is done or called off.
const pushing = ref<StatusPush>()
const pushBusy = ref(false)
const pushPreview = useTemplateRef<{ $el?: HTMLElement }>('pushPreview')
const pushBody = (preview: boolean) =>
  sendJson('POST', {
    stations: stations.value
      .filter((s) => s.id !== '')
      .map((s) => ({ id: s.id, name: s.name || s.id, ...(s.key === '' ? {} : { key: s.key }) })),
    tasks: TASK_STATUSES.map((s) => ({
      id: s,
      name: TASK_STATUS_DISPLAY[s],
      ...(taskKeys.value[s] ? { key: taskKeys.value[s] } : {}),
    })),
    entry: entry.value,
    ...(done.value === NO_DONE ? {} : { done: done.value }),
    preview,
  })

async function previewPush(): Promise<void> {
  pushBusy.value = true
  try {
    pushing.value = await call<StatusPush>('/api/flow/push', pushBody(true))
  } catch (e) {
    toast.add({ title: messageOf(e), color: 'error' })
  } finally {
    pushBusy.value = false
  }
}

// From a finding at the top, where the preview below the statuses is out of sight.
async function previewPushHere(): Promise<void> {
  await previewPush()
  await nextTick()
  pushPreview.value?.$el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
}

// Every station's and task status's key goes into the draft, the ones matched by name too;
// saving the workflow keeps them.
async function push(): Promise<void> {
  pushBusy.value = true
  try {
    const done = await call<StatusPush>('/api/flow/push', pushBody(false))
    for (const k of done.keys) {
      if (k.kind === 'task') taskKeys.value[k.id] = k.key
      else {
        const station = stations.value.find((s) => s.id === k.id)
        if (station) station.key = k.key
      }
    }
    const fresh = await call<FlowResponse>('/api/flow')
    if (loaded.value) loaded.value.trackerStatuses = fresh.trackerStatuses
    pushing.value = undefined
    void check()
    toast.add({
      title: `Every status has its key${
        done.added.length > 0 ? `, ${done.added.length} added to the tracker` : ''
      }. Save the workflow to keep them.`,
      color: 'success',
    })
    if (done.ordered === false)
      toast.add({
        title: "The tracker's board is not in this order: drag its columns there",
        description: stations.value.map((s) => s.name || s.id).join(' › '),
        color: 'warning',
        duration: 0,
      })
  } catch (e) {
    toast.add({ title: messageOf(e), color: 'error' })
  } finally {
    pushBusy.value = false
  }
}

function moveStation(index: number, by: -1 | 1): void {
  const list = stations.value
  const [station] = list.splice(index, 1)
  if (station) list.splice(index + by, 0, station)
}

// A template only fills the new rule in; from then on it is a rule like any other (D109).
function addRule(template?: RuleTemplate): void {
  const agent = loaded.value?.agents[0] ?? ''
  const taken = new Set(rules.value.map((r) => r.id))
  rules.value.push({
    id: template !== undefined && !taken.has(template.id) ? template.id : '',
    watch: '',
    claim: '',
    agent,
    dispatch: template?.dispatch ?? false,
    maxAttempts: null,
    session: template?.session ?? 'fresh',
    outcomes: Object.fromEntries((template?.outcomes ?? []).map((name) => [name, ''])),
    prompt: template?.prompt ?? '',
    model: '',
    effort: '',
  })
}
const addItems = computed(() => [
  [{ label: 'Blank', description: 'Only the engine’s contract', onSelect: () => addRule() }],
  (loaded.value?.templates ?? []).map((t) => ({
    label: t.label,
    description: t.hint,
    onSelect: () => addRule(t),
  })),
])

// The outcomes a rule shows: the one every rule needs, the ones every rule has, then its own.
// A dispatch rule's item ends only where the engine sends it from its tasks (D102).
const outcomeNames = (rule: RuleDraft): string[] =>
  rule.dispatch
    ? [...DISPATCH_OUTCOMES]
    : [...new Set([...REQUIRED_OUTCOMES, ...ENGINE_OUTCOMES, ...Object.keys(rule.outcomes)])]
const ownOutcome = (rule: RuleDraft, name: string): boolean =>
  !(rule.dispatch ? DISPATCH_OUTCOMES : REQUIRED_OUTCOMES).includes(name) &&
  !ENGINE_OUTCOMES.includes(name)

function addOutcome(index: number, rule: RuleDraft): void {
  const name = (newOutcome.value[index] ?? '')
    .trim()
    .replace(/[\s-]+/g, '_')
    .toLowerCase()
  if (name === '') return
  rule.outcomes[name] ??= ''
  newOutcome.value[index] = ''
}

// A dispatch rule keeps the item in watch and ends only where its tasks send it (D102).
function setDispatch(rule: RuleDraft, on: boolean): void {
  rule.dispatch = on
  if (!on) return
  rule.claim = ''
  rule.outcomes = Object.fromEntries(
    Object.entries(rule.outcomes).filter(([name]) => DISPATCH_OUTCOMES.includes(name)),
  )
}

function dropOutcome(rule: RuleDraft, name: string): void {
  const { [name]: _, ...rest } = rule.outcomes
  rule.outcomes = rest
}
</script>

<template>
  <UModal
    v-model:open="open"
    title="Workflow"
    :dismissible="false"
    description="Statuses and rules. Saved, the engine follows them from its next round."
    :ui="{ content: 'sm:max-w-4xl', description: 'pe-8' }"
  >
    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" :title="error" />
      <p v-else-if="!loaded" class="flex items-center gap-2 text-sm text-muted">
        <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />
        Loading the settings…
      </p>
      <section v-else-if="view === 'history'" aria-label="History" class="flex flex-col gap-3">
        <p v-if="!history" class="flex items-center gap-2 text-sm text-muted">
          <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />
          Loading the history…
        </p>
        <p v-else-if="history.length === 0" class="text-sm text-muted">
          Nothing saved yet: the engine runs on the default settings.
        </p>
        <ul v-else class="flex flex-col gap-2">
          <li
            v-for="(v, i) in history"
            :key="v.version"
            :aria-label="`Version ${v.version}`"
            class="flex flex-col gap-2 rounded-md border border-default p-3"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="flex min-w-0 flex-wrap items-center gap-x-2 text-sm">
                <span class="font-medium">Version {{ v.version }}</span>
                <span class="text-muted">
                  {{ v.savedBy || 'Someone' }} ·
                  <time :datetime="v.savedAt">{{ new Date(v.savedAt).toLocaleString() }}</time>
                </span>
                <UBadge v-if="i === 0" label="In use" color="success" variant="subtle" size="sm" />
              </span>
              <UButton
                v-if="i > 0"
                label="Restore"
                icon="i-lucide-history"
                variant="outline"
                size="sm"
                @click="restore(v)"
              />
            </div>
            <p v-if="v.changes.length === 0" class="text-sm text-muted">Saved with no changes.</p>
            <ul v-else class="flex list-disc flex-col gap-1 ps-5 text-sm">
              <li v-for="(c, j) in v.changes" :key="j">
                <!-- Reads as a line of the list until opened; a component would make it a control. -->
                <details v-if="c.before !== undefined">
                  <summary class="cursor-pointer">{{ c.text }}</summary>
                  <div class="mt-1 grid gap-2 sm:grid-cols-2">
                    <figure v-for="side in ['before', 'after'] as const" :key="side">
                      <figcaption class="text-xs text-muted">
                        {{ side === 'before' ? 'Before' : 'After' }}
                      </figcaption>
                      <pre
                        class="max-h-60 overflow-auto rounded bg-elevated p-2 text-xs whitespace-pre-wrap"
                        >{{ c[side] || 'No prompt' }}</pre>
                    </figure>
                  </div>
                </details>
                <span v-else>{{ c.text }}</span>
              </li>
            </ul>
          </li>
        </ul>
      </section>
      <section
        v-else-if="view === 'apply'"
        aria-label="From another board"
        class="flex flex-col gap-3"
      >
        <p class="text-sm text-muted">
          Take parts of another board's workflow into the form. Tracker statuses stay this board's
          own; a status new here is mapped to none until you pick one.
        </p>
        <span class="flex flex-wrap gap-2">
          <UButton
            v-for="b in otherBoards"
            :key="b.id"
            :label="b.name"
            :variant="from?.id === b.id ? 'solid' : 'outline'"
            color="neutral"
            @click="compare(b)"
          />
        </span>
        <p v-if="from && !picks" class="flex items-center gap-2 text-sm text-muted">
          <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />
          Comparing with {{ from.name }}…
        </p>
        <p v-else-if="picks && picks.length === 0" class="text-sm text-muted">
          Nothing differs from {{ from?.name }}.
        </p>
        <UCheckboxGroup
          v-else-if="picks"
          v-model="chosen"
          :items="
            picks.map((p) => ({
              value: p.id,
              label: p.text,
              description: p.details.map((d) => d.text).join(' · '),
            }))
          "
          :legend="`What to take from ${from?.name}`"
        />
        <UButton
          v-if="picks && picks.length > 0"
          label="Put in the form"
          class="self-start"
          :disabled="chosen.length === 0"
          @click="take"
        />
      </section>
      <div v-else-if="loaded" class="flex flex-col gap-8">
        <UAlert
          v-if="takenFrom !== undefined"
          color="info"
          variant="subtle"
          icon="i-lucide-copy"
          :title="`Parts of ${takenFrom} are in the form`"
          description="Save to use them on this board."
        />
        <UAlert
          v-if="restored !== undefined"
          color="info"
          variant="subtle"
          icon="i-lucide-history"
          :title="`Version ${restored} is in the form`"
          description="Save to make it the one in use, as a new version."
        />
        <section
          v-if="findings === undefined || findings.length > 0"
          aria-label="Tracker check"
          class="flex flex-col gap-2"
        >
          <p v-if="findings === undefined" class="flex items-center gap-2 text-sm text-muted">
            <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />
            Checking the saved settings against the tracker…
          </p>
          <UAlert
            v-for="(f, i) in findings"
            :key="i"
            :color="f.level === 'error' ? 'error' : 'warning'"
            variant="subtle"
            :title="f.message"
            :actions="
              f.pushFixes && loaded?.canPush && !pushing
                ? [
                    {
                      label: 'Push the statuses to the tracker',
                      icon: 'i-lucide-upload',
                      color: 'neutral',
                      variant: 'outline',
                      loading: pushBusy,
                      onClick: previewPushHere,
                    },
                  ]
                : []
            "
          />
        </section>
        <section aria-label="Statuses" class="flex flex-col gap-3">
          <h3 class="font-semibold text-highlighted">Statuses</h3>
          <p class="text-sm text-muted">
            In board order. Buttons are where a person can send an item from there.
          </p>
          <ul class="flex flex-col gap-2">
            <li
              v-for="(s, i) in stations"
              :key="i"
              :aria-label="s.name || 'New status'"
              class="flex flex-col gap-2 rounded-md border border-default p-3"
            >
              <div class="flex items-center justify-between gap-2">
                <span class="truncate text-sm font-medium">{{ s.name || 'New status' }}</span>
                <span class="flex shrink-0 items-center gap-1">
                  <UButton
                    icon="i-lucide-arrow-up"
                    :aria-label="`Move ${s.name} up`"
                    color="neutral"
                    variant="ghost"
                    size="sm"
                    :disabled="i === 0"
                    @click="moveStation(i, -1)"
                  />
                  <UButton
                    icon="i-lucide-arrow-down"
                    :aria-label="`Move ${s.name} down`"
                    color="neutral"
                    variant="ghost"
                    size="sm"
                    :disabled="i === stations.length - 1"
                    @click="moveStation(i, 1)"
                  />
                  <UButton
                    icon="i-lucide-trash-2"
                    :aria-label="`Remove ${s.name}`"
                    color="neutral"
                    variant="ghost"
                    size="sm"
                    @click="stations.splice(i, 1)"
                  />
                </span>
              </div>
              <!-- Colour takes the place a tracker status leaves empty, and comes after it when
                   there is one. -->
              <div
                class="grid gap-2"
                :class="
                  loaded.trackerStatuses ? 'sm:grid-cols-[1fr_1fr_1fr_auto]' : 'sm:grid-cols-3'
                "
              >
                <UFormField label="Name">
                  <UInput
                    :model-value="s.name"
                    class="w-full"
                    :autofocus="s.fresh === true"
                    @update:model-value="(v) => rename(s, String(v))"
                  />
                </UFormField>
                <UFormField
                  label="ID"
                  hint="Used by rules"
                  :error="repeatedStations.has(s.id) && 'Another status has this ID'"
                >
                  <UInput
                    :model-value="s.id"
                    class="w-full font-mono"
                    @update:model-value="(v) => setId(s, String(v))"
                  />
                </UFormField>
                <UFormField
                  v-if="loaded.trackerStatuses"
                  label="Tracker status"
                  :error="unheld('item', s.key)"
                >
                  <USelect
                    v-model="s.key"
                    :items="trackerItems"
                    placeholder="Pick one"
                    class="w-full"
                  />
                </UFormField>
                <UFormField label="Colour">
                  <ColourPicker
                    v-model="s.colour"
                    :colours="STATION_COLOURS"
                    :of="s.name || 'the new status'"
                  />
                </UFormField>
              </div>
              <div class="grid items-end gap-2 sm:grid-cols-4">
                <UFormField label="Buttons" class="sm:col-span-2">
                  <USelectMenu
                    v-model="s.outcomes"
                    :items="stationItems.filter((x) => x.value !== s.id)"
                    value-key="value"
                    multiple
                    clear
                    placeholder="None"
                    class="w-full"
                  />
                </UFormField>
                <UFormField label="Flag after" hint="working days">
                  <UInputNumber
                    v-model="s.staleAfterDays"
                    :min="1"
                    placeholder="Never"
                    class="w-full"
                  />
                </UFormField>
                <UCheckbox
                  :model-value="s.person"
                  label="Waits for a person"
                  class="py-1.5"
                  @update:model-value="(v) => (s.person = v === true)"
                />
              </div>
            </li>
          </ul>
          <div class="flex flex-wrap gap-2">
            <UButton
              label="Add a status"
              icon="i-lucide-plus"
              color="neutral"
              variant="ghost"
              size="sm"
              @click="addStation"
            />
            <UButton
              v-if="lost.item.length + lost.task.length > 0"
              label="Match the rest for me"
              icon="i-lucide-wand-sparkles"
              color="neutral"
              variant="ghost"
              size="sm"
              @click="matchRest"
            />
            <UButton
              v-if="loaded.canPush"
              label="Push the statuses to the tracker"
              icon="i-lucide-upload"
              color="neutral"
              variant="ghost"
              size="sm"
              :loading="pushBusy && !pushing"
              @click="previewPush"
            />
            <UButton
              v-if="missingStatuses.length > 0"
              :label="`Add the tracker's other ${missingStatuses.length === 1 ? 'status' : `${missingStatuses.length} statuses`}`"
              icon="i-lucide-list-plus"
              color="neutral"
              variant="ghost"
              size="sm"
              @click="addFromTracker"
            />
          </div>
          <UAlert
            v-if="pushing"
            ref="pushPreview"
            color="warning"
            variant="subtle"
            title="This changes the tracker's workflow, for everyone using it"
            :actions="[
              {
                label: 'Cancel',
                color: 'neutral',
                variant: 'outline',
                onClick: () => (pushing = undefined),
              },
              {
                label:
                  pushing.added.length > 0 ? 'Add them and order the board' : 'Order the board',
                color: 'warning',
                loading: pushBusy,
                onClick: push,
              },
            ]"
          >
            <template #description>
              <p v-if="pushing.added.length > 0">
                Adds {{ pushing.added.map((a) => a.name).join(', ') }}, each reachable from any
                status.
              </p>
              <p v-else>Every status is in the tracker already.</p>
              <p>Puts the board's columns in this order.</p>
              <p v-if="pushing.left.length > 0">
                Stays, since no status here has it and the tracker does not let souzu remove it:
                {{ pushing.left.map((l) => l.name).join(', ') }}. Remove it in the tracker's own
                workflow editor.
              </p>
            </template>
          </UAlert>
          <div class="grid gap-2 sm:grid-cols-3">
            <UFormField label="New items start in">
              <USelect v-model="entry" :items="stationItems" class="w-full" />
            </UFormField>
            <UFormField label="When an agent fails, the item goes to">
              <USelect v-model="failure" :items="stationItems" class="w-full" />
            </UFormField>
            <UFormField label="Finished items are in">
              <USelect
                v-model="done"
                :items="[...stationItems, { label: 'None', value: NO_DONE }]"
                class="w-full"
              />
            </UFormField>
            <UFormField
              v-if="loaded.trackerStatuses"
              label="Cards in a status no station has show in"
            >
              <USelect
                v-model="unmapped"
                :items="[{ label: 'Where new items start', value: AT_ENTRY }, ...stationItems]"
                class="w-full"
              />
            </UFormField>
          </div>
        </section>

        <section aria-label="Rules" class="flex flex-col gap-3">
          <h3 class="font-semibold text-highlighted">Rules</h3>
          <p class="text-sm text-muted">
            An agent picks up items in the status a rule watches, does what the prompt says, and the
            engine moves the item where the outcome it reports goes.
          </p>
          <ul class="flex flex-col gap-3">
            <li
              v-for="(r, i) in rules"
              :key="i"
              :aria-label="r.id || 'New rule'"
              class="flex flex-col gap-3 rounded-md border border-default p-3"
            >
              <div class="flex items-center justify-between gap-2">
                <span class="truncate font-mono text-sm font-medium">{{ r.id || 'New rule' }}</span>
                <UButton
                  icon="i-lucide-trash-2"
                  :aria-label="`Remove the rule ${r.id}`"
                  color="neutral"
                  variant="ghost"
                  size="sm"
                  @click="rules.splice(i, 1)"
                />
              </div>
              <div class="grid gap-2 sm:grid-cols-3">
                <UFormField
                  label="Name"
                  :error="repeatedRules.has(r.id) && 'Another rule has this name'"
                >
                  <UInput v-model="r.id" class="w-full font-mono" :autofocus="r.id === ''" />
                </UFormField>
                <UFormField label="Watches">
                  <USelect
                    v-model="r.watch"
                    :items="stationItems"
                    placeholder="Pick one"
                    class="w-full"
                  />
                </UFormField>
                <UFormField label="Agent">
                  <USelect v-model="r.agent" :items="loaded.agents" class="w-full" />
                </UFormField>
              </div>
              <div
                v-if="overridesOf(r)?.model || overridesOf(r)?.effort"
                class="grid gap-2 sm:grid-cols-3"
              >
                <template v-for="key in ['model', 'effort'] as const" :key="key">
                  <UFormField
                    v-if="overridesOf(r)?.[key]"
                    :label="key === 'model' ? 'Model' : 'Effort'"
                  >
                    <div class="flex gap-2">
                      <USelect
                        :model-value="
                          typedOverride(i, key, r, overridesOf(r)![key]!) ? CUSTOM : r[key] || NONE
                        "
                        :items="overrideItems(overridesOf(r)![key]!)"
                        class="min-w-0 flex-1"
                        @update:model-value="(v) => pickOverride(i, key, r, v)"
                      />
                      <UInput
                        v-if="typedOverride(i, key, r, overridesOf(r)![key]!)"
                        v-model="r[key]"
                        :placeholder="key === 'model' ? 'Another model' : 'Another level'"
                        v-bind="{
                          'aria-label': `${key === 'model' ? 'Model' : 'Effort'}, typed in`,
                        }"
                        autocomplete="off"
                        class="min-w-0 flex-1 font-mono"
                      />
                    </div>
                  </UFormField>
                </template>
              </div>
              <div class="flex flex-col gap-1">
                <span class="text-sm font-medium">Where the item goes</span>
                <div
                  v-for="name in outcomeNames(r)"
                  :key="name"
                  class="grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-1 sm:grid-cols-3"
                >
                  <span class="col-span-2 flex flex-col sm:col-span-1">
                    <span class="text-sm">{{ outcomeLabel(name) }}</span>
                    <span v-if="OUTCOME_TEXT[name]" class="text-xs text-muted">{{
                      OUTCOME_TEXT[name]?.hint
                    }}</span>
                  </span>
                  <UFormField :label="`${r.id} ${name}`" :ui="{ label: 'sr-only' }">
                    <USelect
                      :model-value="r.outcomes[name] ?? ''"
                      :items="stationItems"
                      :placeholder="ENGINE_OUTCOMES.includes(name) ? failureName : 'Pick one'"
                      class="w-full"
                      @update:model-value="(v) => (r.outcomes[name] = String(v))"
                    />
                  </UFormField>
                  <UButton
                    v-if="ownOutcome(r, name)"
                    icon="i-lucide-trash-2"
                    :aria-label="`Remove the outcome ${name}`"
                    color="neutral"
                    variant="ghost"
                    size="sm"
                    class="justify-self-start"
                    @click="dropOutcome(r, name)"
                  />
                </div>
                <form
                  v-if="!r.dispatch"
                  class="grid grid-cols-[1fr_auto] items-center gap-2 sm:grid-cols-3"
                  @submit.prevent="addOutcome(i, r)"
                >
                  <UFormField :label="`Another outcome for ${r.id}`" :ui="{ label: 'sr-only' }">
                    <UInput
                      :model-value="newOutcome[i] ?? ''"
                      placeholder="Another outcome, e.g. approve"
                      class="w-full"
                      @update:model-value="(v) => (newOutcome[i] = String(v))"
                    />
                  </UFormField>
                  <UButton
                    type="submit"
                    label="Add"
                    color="neutral"
                    variant="outline"
                    class="justify-self-start"
                  />
                </form>
              </div>
              <div class="grid gap-2 sm:grid-cols-3">
                <UFormField v-if="!r.dispatch" label="While working">
                  <USelect
                    :model-value="r.claim || NONE"
                    :items="[{ label: 'Leave it where it is', value: NONE }, ...stationItems]"
                    class="w-full"
                    @update:model-value="(v) => (r.claim = v === NONE ? '' : String(v))"
                  />
                </UFormField>
                <UFormField label="Attempts">
                  <UInputNumber
                    :model-value="r.maxAttempts"
                    :min="1"
                    :placeholder="`${loaded.defaultMaxAttempts} (default)`"
                    class="w-full"
                    @update:model-value="(v) => (r.maxAttempts = typeof v === 'number' ? v : null)"
                  />
                </UFormField>
                <UFormField label="Session">
                  <USelect
                    :model-value="r.session"
                    :items="[
                      { label: 'New conversation each run', value: 'fresh' },
                      { label: 'Continue the last one on this item', value: 'per-item' },
                    ]"
                    class="w-full"
                    @update:model-value="(v) => (r.session = v as RuleDraft['session'])"
                  />
                </UFormField>
              </div>
              <div class="flex flex-col gap-2">
                <USwitch
                  :model-value="r.dispatch"
                  label="Dispatch"
                  description="The engine runs the item's tasks itself, one agent per task, and moves the item when they are through. A note a person left on the item is turned into tasks first."
                  @update:model-value="(v) => setDispatch(r, v)"
                />
              </div>
              <UFormField label="Prompt" hint="Empty: only the engine’s contract">
                <PromptInput
                  v-model="r.prompt"
                  :skills="skills[r.agent] ?? []"
                  placeholder="What the agent is to do here. Add a rule from a template to start from one. Type / for the agent's skills."
                />
              </UFormField>
            </li>
          </ul>
          <UDropdownMenu :items="addItems" :content="{ align: 'end' }">
            <UButton
              label="Add a rule"
              icon="i-lucide-plus"
              trailing-icon="i-lucide-chevron-down"
              color="neutral"
              variant="ghost"
              size="sm"
              class="self-start"
              :disabled="loaded.agents.length === 0"
            />
          </UDropdownMenu>
        </section>

        <section
          v-if="loaded.trackerStatuses"
          aria-label="Task statuses"
          class="flex flex-col gap-3"
        >
          <h3 class="font-semibold text-highlighted">Task statuses in the tracker</h3>
          <p class="text-sm text-muted">
            Tasks always go through these five steps. Pick the tracker status each step is kept in,
            as Tracker status does for each status above. Steps can share one; the tracker then
            shows the earliest of them. Not used: no task goes to that step.
          </p>
          <div class="grid gap-2 sm:grid-cols-3">
            <UFormField
              v-for="status in TASK_STATUSES"
              :key="status"
              :label="TASK_STATUS_DISPLAY[status] ?? status"
              :error="unheld('task', taskKeys[status])"
            >
              <USelect
                :model-value="taskKeys[status] || NONE"
                :items="taskTrackerItems"
                class="w-full"
                @update:model-value="(v) => (taskKeys[status] = v === NONE ? '' : String(v))"
              />
            </UFormField>
          </div>
        </section>

        <section aria-label="Hold" class="flex flex-col gap-3">
          <h3 class="font-semibold text-highlighted">Hold</h3>
          <UFormField
            label="Hold label"
            description="Put this label on an item and no agent touches it."
            class="sm:w-1/2"
          >
            <UInput v-model="hold" class="w-full" />
          </UFormField>
        </section>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full flex-wrap items-center gap-2">
        <UButton
          v-if="view === 'form'"
          label="History"
          icon="i-lucide-history"
          color="neutral"
          variant="ghost"
          :disabled="!loaded"
          @click="showHistory"
        />
        <UButton
          v-if="view === 'form' && otherBoards.length > 0"
          label="From another board"
          icon="i-lucide-copy"
          color="neutral"
          variant="ghost"
          :disabled="!loaded"
          @click="((view = 'apply'), (from = undefined), (picks = undefined))"
        />
        <UButton
          v-if="view !== 'form'"
          label="Back to the form"
          icon="i-lucide-arrow-left"
          color="neutral"
          variant="ghost"
          @click="view = 'form'"
        />
        <span class="ms-auto flex gap-2">
          <UButton label="Cancel" color="neutral" variant="ghost" @click="open = false" />
          <UButton
            label="Save"
            :loading="saving"
            :disabled="!loaded || clashes || view !== 'form'"
            @click="save"
          />
        </span>
      </div>
    </template>
  </UModal>
</template>
