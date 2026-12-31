<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  onUnmounted,
  ref,
  useTemplateRef,
  watch,
} from 'vue'
import {
  ApiError,
  boardLink,
  call,
  currentBoard,
  messageOf,
  sendJson,
  showBoard,
  type Account,
  type Approval,
  type AuthState,
  type Board,
  type Item,
} from './api'
import AccountMenu from './components/AccountMenu.vue'
import BoardFilter from './components/BoardFilter.vue'
import Boards from './components/Boards.vue'
import Accounts from './components/Accounts.vue'
import Agents from './components/Agents.vue'
import Assistant from './components/Assistant.vue'
import AssistantChat from './components/AssistantChat.vue'
import General from './components/General.vue'
import ExportSettings from './components/ExportSettings.vue'
import ImportSettings from './components/ImportSettings.vue'
import Repositories from './components/Repositories.vue'
import Store from './components/Store.vue'
import StaleBadge from './components/StaleBadge.vue'
import DueBadge from './components/DueBadge.vue'
import EstimateBadge from './components/EstimateBadge.vue'
import ImportJira from './components/ImportJira.vue'
import Tracker from './components/Tracker.vue'
import Planning from './components/Planning.vue'
import ItemDetail from './components/ItemDetail.vue'
import Settings from './components/Settings.vue'
import Backlog from './components/Backlog.vue'
import History from './components/History.vue'
import MarkdownEditor from './components/MarkdownEditor.vue'
import Roadmap from './components/Roadmap.vue'
import StartSprint from './components/StartSprint.vue'
import Statistics from './components/Statistics.vue'
import CompleteSprint from './components/CompleteSprint.vue'
import CompleteSprintButton from './components/CompleteSprintButton.vue'
import { timeLeft, type Sprint } from './sprint'
import SignIn from './components/SignIn.vue'
import SouzuMark from './components/SouzuMark.vue'
import { toStoredMarkdown } from './editor'
import { epicColour, stationColour } from './palette'
import { avatarOf, UNASSIGNED_AVATAR, type Person } from './person'
import { copyCode } from './markdown'
import { isCovered, isTyping, undoKey, undoSteps } from './undo'
import { estimates } from './estimates'
import { mayChange } from './viewer'
import {
  passesFilter,
  type CardFilter,
  type EstimateStep,
  type PlacedEpics,
  type StationColour,
} from '@souzu/core'

interface Column {
  status: string
  displayName: string
  handledBy?: 'engine' | 'person'
  colour: StationColour
  // Where a person can send the item from this status, the last the main choice.
  outcomes: string[]
  items: Item[]
}

// On a phone a header button is its icon alone, as square as the icon buttons beside it, so
// the row fits; the label stays for screen readers.
const NARROW_ICON = {
  base: 'max-sm:p-1.5',
  label: 'max-sm:sr-only',
  trailingIcon: 'max-sm:hidden',
}
const HANDLED_BY = {
  engine: {
    icon: 'i-lucide-radar',
    color: 'text-info',
    hint: 'An agent picks items up from here on its own',
  },
  person: { icon: 'i-lucide-eye', color: 'text-warning', hint: 'Waiting for a person' },
} as const

const auth = ref<AuthState>()
const signedIn = computed(() => auth.value?.mode === 'none' || auth.value?.me !== undefined)

const columns = ref<Column[]>([])
// Refs an agent is working on right now, and of those the ones told to stop.
const running = ref<string[]>([])
const stopping = ref<string[]>([])
// Calls agents wait on a person for (D107).
const approvals = ref<Approval[]>([])
const waitingOn = (ref: string): Approval[] => approvals.value.filter((a) => a.item === ref)
const loaded = ref(false)
const holdLabel = ref('hold')
const paused = ref(false)
// Whose cards this viewer sees (D144), kept in the browser: picked people's, and UNASSIGNED for
// the ones nobody has. None picked: everyone's. Only the engine's own setting decides what it
// takes. People are read on entering and after a tracker save, not with every board reload.
const PEOPLE_KEY = 'souzu-board-people'
const UNASSIGNED = '_unassigned'
const people = ref<Person[]>([])
const picked = ref<string[]>(
  (() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(PEOPLE_KEY) ?? '[]')
      return Array.isArray(saved) ? saved.filter((v): v is string => typeof v === 'string') : []
    } catch {
      return []
    }
  })(),
)
const pickable = computed(() => [
  { label: 'Unassigned', value: UNASSIGNED, avatar: UNASSIGNED_AVATAR },
  ...people.value.map((p) => ({ label: p.name, value: p.id, avatar: avatarOf(p) })),
])
// A card wears its person's face as the picker draws it, so a person reads the same everywhere
// (D172). Someone the list lacks, as the engine's own app account, gets a plain one.
const faceOf = computed(() => new Map(pickable.value.map((p) => [p.value, p.avatar])))
const cardFace = (item: Item) =>
  faceOf.value.get(item.assignee ?? UNASSIGNED) ?? {
    icon: 'i-lucide-user',
    alt: item.assigneeName ?? item.assignee ?? '',
  }
const cardPerson = (item: Item): string =>
  item.assignee === undefined ? 'Unassigned' : (item.assigneeName ?? item.assignee)

// The card's face is also where it is handed to someone else (D183). The board reloads after:
// the viewer may be looking at one person's cards.
async function assignCard(item: Item, to: string): Promise<void> {
  if (to === (item.assignee ?? UNASSIGNED)) return
  const now = to === UNASSIGNED ? undefined : to
  await steps.record(
    assignTo(item.ref, now).then((ok) =>
      ok ? reassigning(item.ref, item.assignee, now) : undefined,
    ),
  )
}
async function assignTo(ref: string, to: string | undefined): Promise<boolean> {
  try {
    const item = await call<Item>(
      `/api/items/${encodeURIComponent(ref)}/assignee`,
      sendJson('PUT', { assignee: to ?? null }),
    )
    updated(item)
    await load()
    return true
  } catch (e) {
    toast.add({ title: messageOf(e), color: 'error' })
    return false
  }
}
const reassigning = (ref: string, was: string | undefined, now: string | undefined) => ({
  undo: () => assignTo(ref, was),
  redo: () => assignTo(ref, now),
})
function assignedInDetail(ref: string, was: string | undefined, now: string | undefined): void {
  void steps.record(Promise.resolve(reassigning(ref, was, now)))
}
// Until the people are read, the saved pick is trusted, so the board's first read is already
// the viewer's own cards rather than everyone's. Once read, one picked who is no longer on the
// tracker would hide cards nobody can unpick.
const peopleRead = ref(false)
const shownFor = computed(() =>
  !peopleRead.value
    ? picked.value
    : people.value.length === 0
      ? []
      : picked.value.filter((v) => v === UNASSIGNED || people.value.some((p) => p.id === v)),
)
// What the picker wears in front once someone is picked: their faces stacked, as Jira does,
// the names only for a screen reader.
const pickedFaces = computed(() =>
  shownFor.value.flatMap((v) => pickable.value.find((p) => p.value === v) ?? []),
)
const boardUrl = computed(() => {
  if (shownFor.value.length === 0) return '/api/board'
  const query = new URLSearchParams()
  for (const v of shownFor.value)
    if (v === UNASSIGNED) query.set('unassigned', '1')
    else query.append('person', v)
  return `/api/board?${query.toString()}`
})
async function loadPeople(): Promise<void> {
  people.value = await call<typeof people.value>('/api/people').catch(() => [])
  peopleRead.value = true
}
watch(picked, (now) => {
  try {
    localStorage.setItem(PEOPLE_KEY, JSON.stringify(now))
  } catch {
    // Blocked storage: it lasts until the page reloads.
  }
})
// A new pick, or the people read with a saved pick dropped: the cards shown are someone else's.
watch(boardUrl, () => void load())
// Agents whose last check found an error: their rules start nothing (D119).
const blockedAgents = ref<string[]>([])
// Statuses keyed to something the tracker lacks: the engine starts nothing until they are
// mapped on the settings page (D91).
const unmatched = ref<string[]>([])
const imports = ref(false)
const importJiraOpen = ref(false)
const unmatchedNames = computed(() =>
  unmatched.value
    .map((s) => (s.startsWith('task ') ? `task status ${s.slice(5)}` : statusName(s)))
    .join(', '),
)
const settingsOpen = ref(false)
const generalOpen = ref(false)
const boardsOpen = ref(false)
const exportOpen = ref(false)
const importOpen = ref(false)
// Nothing saved here yet: the board offers to start from someone's settings export (D167).
// The boards this person sees (D155), and the one the page shows.
const boards = ref<Board[]>([])
const shownBoard = computed(() => boards.value.find((b) => b.id === currentBoard()))
const boardItems = computed(() =>
  boards.value.map((b) => ({
    label: b.name,
    icon: b.id === currentBoard() ? 'i-lucide-check' : undefined,
    onSelect: () => location.assign(boardLink(b.id)),
  })),
)
const reposOpen = ref(false)
const trackerOpen = ref(false)
const planningOpen = ref(false)
const storeOpen = ref(false)
const agentsOpen = ref(false)
const assistantOpen = ref(false)
const accountsOpen = ref(false)
const editsFlow = computed(
  () =>
    auth.value?.mode === 'none' ||
    auth.value?.me?.access === 'admin' ||
    auth.value?.me?.access === 'maintainer',
)
watch(auth, (now) => (mayChange.value = now?.me?.access !== 'viewer'), { immediate: true })
// The gear holds what is the instance's, each item for whoever may change it; what is your
// own stays under your name (D105).
const isAdmin = computed(() => auth.value?.mode === 'none' || auth.value?.me?.access === 'admin')
// Grouped by what each page is about; a group only shows when it has a page for whoever looks.
const settingsItems = computed(() =>
  [
    {
      label: 'Work',
      items: [
        ...(editsFlow.value
          ? [{ label: 'Workflow', onSelect: () => (settingsOpen.value = true) }]
          : []),
        ...(isAdmin.value
          ? [
              { label: 'Planning', onSelect: () => (planningOpen.value = true) },
              { label: 'Repositories', onSelect: () => (reposOpen.value = true) },
            ]
          : []),
      ],
    },
    {
      label: 'AI',
      items: isAdmin.value
        ? [
            { label: 'Agents', onSelect: () => (agentsOpen.value = true) },
            { label: 'Assistant', onSelect: () => (assistantOpen.value = true) },
          ]
        : [],
    },
    {
      label: 'Data',
      items: [
        ...(isAdmin.value
          ? [
              { label: 'Tracker', onSelect: () => (trackerOpen.value = true) },
              { label: 'Store', onSelect: () => (storeOpen.value = true) },
            ]
          : []),
        ...(editsFlow.value && imports.value
          ? [{ label: 'Import from Jira', onSelect: () => (importJiraOpen.value = true) }]
          : []),
      ],
    },
    {
      label: 'Engine',
      items: isAdmin.value
        ? [
            { label: 'Boards', onSelect: () => (boardsOpen.value = true) },
            { label: 'General', onSelect: () => (generalOpen.value = true) },
          ]
        : [],
    },
    {
      label: 'People',
      items:
        isAdmin.value && auth.value?.me !== undefined
          ? [{ label: 'Accounts', onSelect: () => (accountsOpen.value = true) }]
          : [],
    },
    // What is about the whole instance rather than one page of it, e.g. the settings export
    // (D167).
    {
      label: 'System',
      items: isAdmin.value
        ? [
            { label: 'Export settings', onSelect: () => (exportOpen.value = true) },
            { label: 'Import settings', onSelect: () => (importOpen.value = true) },
          ]
        : [],
    },
  ]
    .filter((g) => g.items.length > 0)
    .map((g) => [{ label: g.label, type: 'label' as const }, ...g.items]),
)
const tasks = ref<Record<string, { done: number; total: number }>>({})
// Items that have sat in their column too long, and for how many working days (D219).
const stale = ref<Record<string, number>>({})
// Items a Run sent off on failing or giving up, while they are still where it put them.
const failed = ref<
  Record<string, { outcome: 'failed' | 'max_attempts'; rule: string; attempts: number }>
>({})
const error = ref('')
const open = ref(false)
const title = ref('')
const body = ref('')
const saving = ref(false)
const dragging = ref<Item>()
// Refs with a move in flight. A second move would carry a stale `from` and hit a conflict
// the person caused themselves, so the card is locked until the first one answers.
const pending = ref<string[]>([])
const over = ref<string>()
// The card a drop would go next to, and on which side of it: the pointer's half (D115).
const slot = ref<{ ref: string; side: 'before' | 'after' }>()
function slotAt(e: DragEvent, item: Item): void {
  if (!dragging.value || dragging.value.ref === item.ref) return void (slot.value = undefined)
  const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
  slot.value = { ref: item.ref, side: e.clientY < box.top + box.height / 2 ? 'before' : 'after' }
}
// The column a drop would actually move the card to; its own column is not one.
const target = computed(() =>
  dragging.value && over.value !== dragging.value.status ? over.value : undefined,
)
const toast = useToast()
const detailOpen = ref(false)
const detailRef = ref('')
const boardEl = useTemplateRef('boardEl')
// The page with a list of its own, when one is open: what the detail changes shows there too.
const backlogPage = useTemplateRef('backlogPage')
const historyPage = useTemplateRef('historyPage')
const roadmapPage = useTemplateRef('roadmapPage')
const lists = () =>
  [backlogPage.value, historyPage.value, roadmapPage.value].filter((p) => p !== null)

const allItems = computed(() => columns.value.flatMap((c) => c.items))
// Narrows the cards drawn and nothing else (D220): moves, notifications and the detail still
// work on the whole board. Done here rather than by the server so typing answers at once.
const cardFilter = ref<Required<CardFilter>>({ text: '', epics: [], categories: [], tags: [] })
const places = ref<PlacedEpics>({ epics: [], tags: [], categories: [] })
async function loadPlaces(): Promise<void> {
  places.value = await call<PlacedEpics>('/api/epics').catch(() => places.value)
}
const placeOf = computed(() => new Map(places.value.epics.map((e) => [e.ref, e])))
const shows = (item: Item): boolean => passesFilter(item, cardFilter.value, placeOf.value)
const shownColumns = computed(() =>
  columns.value.map((c) => ({ ...c, total: c.items.length, items: c.items.filter(shows) })),
)
// Kept beside the item on a local board, so each changes there without a new version.
const kept = (i: Item): string =>
  `${i.assignee ?? ''}|${i.dueDate ?? ''}|${i.estimate ?? ''}|${i.epic?.ref ?? ''}`
const detailItem = computed(() => allItems.value.find((i) => i.ref === detailRef.value))
// What the board knows about the open item; the detail reads itself again when it changes.
const detailSeen = computed(() => {
  const i = detailItem.value
  const r = detailRef.value
  return i
    ? `${i.status}|${i.version}|${i.labels.join()}|${kept(i)}|${running.value.includes(r)}|${stopping.value.includes(r)}|${waitingOn(r).length}`
    : ''
})

// Our own writes, until the board's search has caught up with them (D54). Until then a reload
// still lists the card as it was before, or not at all, and would undo it on screen for a
// moment. `before` is what the board showed then: once it lists anything else, it is newer
// than us, the engine's move included, and wins.
const recent = new Map<string, { item: Item | null; before: string | undefined; at: number }>()
const stateOf = (i: Item | undefined): string | undefined =>
  i === undefined ? undefined : `${i.status}|${i.version}|${kept(i)}`
function remember(item: Item | null, ref: string, before: Item | undefined): void {
  recent.set(ref, { item, before: stateOf(before), at: Date.now() })
}

function openDetail(item: Pick<Item, 'ref'>): void {
  detailRef.value = item.ref
  detailOpen.value = true
}

const statusName = (status: string): string =>
  columns.value.find((c) => c.status === status)?.displayName ?? status
// A status no station has any more keeps the plain badge.
const statusColour = (status: string): string => {
  const colour = columns.value.find((c) => c.status === status)?.colour
  return colour === undefined ? '' : stationColour(colour)
}

const canAnimate = (): boolean =>
  typeof document.startViewTransition === 'function' &&
  !matchMedia('(prefers-reduced-motion: reduce)').matches

// A card that changed column flies there (View Transitions). Not one a person is dragging:
// it is already where they dropped it. Not under an open dialog either: the flight is drawn
// above every layer of the page, so no z-index keeps it behind the dialog.
function columnsChange(moved: boolean, update: () => void): void {
  if (!moved || dragging.value || !canAnimate() || document.querySelector('[role="dialog"]'))
    return update()
  document.startViewTransition(async () => {
    update()
    await nextTick()
  })
}

const columnOf = (columns: readonly Column[]): Map<string, string> =>
  new Map(columns.flatMap((c) => c.items.map((i) => [i.ref, c.status] as const)))

// A view-transition-name is an identifier: anything else in a ref becomes _.
const flightName = (ref: string): string => `card-${ref.replace(/[^A-Za-z0-9_-]/g, '_')}`

// Puts the card in the column its status names: in place when it is already there (an
// edit), at the end when it moved.
function place(item: Item): void {
  const was = columnOf(columns.value).get(item.ref)
  columnsChange(was !== undefined && was !== item.status, () => put(item))
}

function put(item: Item): void {
  const target = columns.value.find((c) => c.status === item.status)
  const at = target?.items.findIndex((i) => i.ref === item.ref) ?? -1
  if (target && at >= 0) {
    target.items[at] = item
    return
  }
  for (const column of columns.value) column.items = column.items.filter((i) => i.ref !== item.ref)
  target?.items.push(item)
  // The mark only holds while it stays where the failed Run sent it (D93), so it goes with the
  // move instead of waiting for the next read of the board.
  delete failed.value[item.ref]
}

// Desktop notifications for this viewer when something waits on a person: an item landing in a
// station a person handles, or a call an agent asks to make. Only while the tab is hidden; on
// screen the board shows it. Off unless the viewer turned it on, which also asks the browser.
const NOTIFY_KEY = 'souzu-notify'
const canNotify = typeof Notification !== 'undefined'
const notifying = ref(
  canNotify &&
    Notification.permission === 'granted' &&
    (() => {
      try {
        return localStorage.getItem(NOTIFY_KEY) === 'true'
      } catch {
        return false
      }
    })(),
)
async function toggleNotify(): Promise<void> {
  const on =
    !notifying.value &&
    (Notification.permission === 'granted' ||
      (await Notification.requestPermission()) === 'granted')
  if (!notifying.value && !on)
    toast.add({
      title: 'The browser does not allow notifications here',
      description: "Allow them in the site's settings, then turn them on again.",
      color: 'warning',
    })
  notifying.value = on
  try {
    localStorage.setItem(NOTIFY_KEY, String(on))
  } catch {
    // Blocked storage: it lasts until the page reloads.
  }
}
function notify(title: string, body: string, item: Item | undefined): void {
  if (!notifying.value || !document.hidden) return
  const n = new Notification(title, { body, tag: title })
  n.onclick = () => {
    window.focus()
    if (item) openDetail(item)
    n.close()
  }
}
function notifyChanges(before: Map<string, string>, board: Column[], asked: Approval[]): void {
  // The first read has nothing to compare with.
  if (!loaded.value) return
  for (const column of board)
    if (column.handledBy === 'person')
      for (const item of column.items) {
        const was = before.get(item.ref)
        if (was !== column.status)
          notify(`${item.ref} waits for you`, `${item.title}: ${column.displayName}`, item)
      }
  const known = new Set(approvals.value.map((a) => a.id))
  for (const a of asked)
    if (!known.has(a.id)) {
      const item = board.flatMap((c) => c.items).find((i) => i.ref === a.item)
      notify(`${a.item}: an agent asks to run ${a.tool}`, item?.title ?? '', item)
    }
}

// The done column can be cleared: its cards leave the board and stay in the tracker, until
// someone shows them again (D150).
const doneStatus = ref<string>()
// Where a new item starts: its column carries the New item button.
const entryStatus = ref<string>()
const cleared = ref(0)
// On a board with sprints, the ones under way: what the columns hold (D201). Unset on a board
// without sprints.
const sprints = ref<Sprint[]>()
// While none is, the next one planned, whose items the columns hold instead (D234).
const upcoming = ref<Sprint>()
const startOpen = ref(false)
// Whether the board keeps items off it to plan: sprints, or a backlog alone.
const planning = ref<'sprints' | 'backlog'>()
// Neither sprints nor a backlog, on a tracker an admin can turn its own backlog on in (D214).
const backlogOff = ref(false)
const turningOn = ref(false)
const turnOnOpen = ref(false)
async function turnOnBacklog(): Promise<void> {
  turningOn.value = true
  try {
    await call('/api/backlog/enable', sendJson('POST', {}))
    turnOnOpen.value = false
    await load()
    showView('backlog')
  } catch (e) {
    toast.add({ title: messageOf(e), color: 'error' })
  } finally {
    turningOn.value = false
  }
}
// The Backlog, History, Roadmap or Statistics page in place of the board, named in the address
// as ?view= (D201, D203, D208, D231).
type View = 'board' | 'backlog' | 'history' | 'roadmap' | 'statistics'
const VIEWS = {
  board: { label: 'Board', icon: 'i-lucide-kanban' },
  backlog: { label: 'Backlog', icon: 'i-lucide-list-todo' },
  history: { label: 'History', icon: 'i-lucide-history' },
  roadmap: { label: 'Roadmap', icon: 'i-lucide-gantt-chart' },
  statistics: { label: 'Statistics', icon: 'i-lucide-chart-column' },
} as const
const view = ref<View>(
  ((v) => (v !== null && Object.hasOwn(VIEWS, v) ? (v as View) : 'board'))(
    new URLSearchParams(globalThis.location?.search ?? '').get('view'),
  ),
)
function showView(next: View): void {
  view.value = next
  const url = new URL(location.href)
  if (next === 'board') url.searchParams.delete('view')
  else url.searchParams.set('view', next)
  history.replaceState(history.state, '', url)
}
const onBacklog = computed(() => view.value === 'backlog' && planning.value !== undefined)
// The page shown now, and the others to switch to.
const shownView = computed<View>(() =>
  view.value === 'backlog' && !onBacklog.value ? 'board' : view.value,
)
// The roadmap is where tags and categories change.
watch(shownView, (now) => {
  if (now === 'board') void loadPlaces()
})
const viewItems = computed(() => [
  (['board', 'backlog', 'history', 'roadmap', 'statistics'] as const)
    .filter((v) => v !== 'backlog' || planning.value !== undefined)
    .map((v) => ({
      label: VIEWS[v].label,
      icon: VIEWS[v].icon,
      type: 'checkbox' as const,
      checked: shownView.value === v,
      onSelect: () => showView(v),
    })),
  ...(backlogOff.value && isAdmin.value
    ? [
        [
          {
            label: 'Turn on the backlog…',
            icon: VIEWS.backlog.icon,
            onSelect: () => (turnOnOpen.value = true),
          },
        ],
      ]
    : []),
])
// Read the Backlog page again from scratch, after a sprint was completed above it.
const backlogRound = ref(0)
// The same for the Statistics page, whose figures are of the board as it was set up when read,
// and for the Roadmap, whose Undo is of no use on another tracker.
const statisticsRound = ref(0)
const roadmapRound = ref(0)
const completing = ref<{ sprint: Sprint; unfinished: string[]; working: string[] }>()
const completeOpen = computed({
  get: () => completing.value !== undefined,
  set: (v) => {
    if (!v) completing.value = undefined
  },
})
const stationNames = computed(() =>
  Object.fromEntries(columns.value.map((c) => [c.status, c.displayName])),
)
// The dialog says how many are not done and which agents stop: read off the whole board when
// this one shows only some people's cards.
const asking = ref(false)
async function askToComplete(sprint: Sprint): Promise<void> {
  asking.value = true
  try {
    const board =
      shownFor.value.length === 0
        ? { columns: columns.value, running: running.value }
        : await call<{ columns: Column[]; running: string[] }>('/api/board')
    completing.value = {
      sprint,
      unfinished: board.columns
        .filter((c) => c.status !== doneStatus.value)
        .flatMap((c) => c.items.map((i) => i.ref)),
      working: board.running,
    }
  } catch (e) {
    toast.add({ title: messageOf(e), color: 'error' })
  } finally {
    asking.value = false
  }
}
function completed(): void {
  void load()
  backlogRound.value++
}
const clearOpen = ref(false)
async function clearDone(show: boolean): Promise<void> {
  try {
    await call('/api/board/clear-done', sendJson('POST', { show }))
    clearOpen.value = false
    await load()
  } catch (e) {
    toast.add({ title: messageOf(e), color: 'error' })
  }
}

async function load(): Promise<void> {
  const url = boardUrl.value
  try {
    const board = await call<{
      columns: Column[]
      running: string[]
      stopping: string[]
      tasks: Record<string, { done: number; total: number }>
      stale: Record<string, number>
      holdLabel: string
      paused: boolean
      roles: { entry: string; done?: string }
      cleared: number
      sourced: boolean
      estimates: EstimateStep[]
      unmatched: string[]
      imports: boolean
      failed: Record<string, { outcome: 'failed' | 'max_attempts'; rule: string; attempts: number }>
      approvals: Approval[]
      blockedAgents: string[]
      assignee?: string
      planning?: 'sprints' | 'backlog'
      sprints?: Sprint[]
      upcoming?: Sprint
      backlogOff?: boolean
    }>(url)
    // A read for a pick since changed is older than the one now on its way.
    if (url !== boardUrl.value) return
    const before = columnOf(columns.value)
    notifyChanges(before, board.columns, board.approvals)
    const after = columnOf(board.columns)
    const moved = [...after].some(([ref, status]) => (before.get(ref) ?? status) !== status)
    columnsChange(moved, () => {
      columns.value = board.columns
      for (const [ref, mine] of recent) {
        const listed = stateOf(board.columns.flatMap((c) => c.items).find((i) => i.ref === ref))
        if (Date.now() - mine.at > 60_000 || listed !== mine.before) {
          recent.delete(ref)
          continue
        }
        if (mine.item) put(mine.item)
        else
          for (const column of columns.value)
            column.items = column.items.filter((i) => i.ref !== ref)
      }
    })
    loaded.value = true
    running.value = board.running
    stopping.value = board.stopping
    approvals.value = board.approvals
    holdLabel.value = board.holdLabel
    paused.value = board.paused
    doneStatus.value = board.roles.done
    entryStatus.value = board.roles.entry
    sourced.value = board.sourced
    estimates.value = board.estimates
    cleared.value = board.cleared
    planning.value = board.planning
    backlogOff.value = board.backlogOff === true
    sprints.value = board.sprints
    upcoming.value = board.upcoming
    blockedAgents.value = board.blockedAgents
    unmatched.value = board.unmatched
    imports.value = board.imports
    failed.value = board.failed
    tasks.value = board.tasks
    stale.value = board.stale
    error.value = ''
  } catch (e) {
    error.value = messageOf(e)
  }
}

// The engine moves items on its own, so the board reads itself again every few seconds.
// Not while a card is in someone's hand, and not right after a write of ours: the board can
// lag behind writes (D54) and would put the card back where it was for a moment.
// Not while the tab is hidden either, since each read is a search against the tracker;
// coming back reads at once. With notifications on it keeps reading, less often.
const REFRESH_MS = 5000
const HIDDEN_REFRESH_MS = 30_000
let lastRead = 0
let lastWrite = 0
const wrote = (): void => {
  lastWrite = Date.now()
}
function reload(): void {
  if (!signedIn.value) return
  if (document.hidden && (!notifying.value || Date.now() - lastRead < HIDDEN_REFRESH_MS)) return
  if (dragging.value || pending.value.length > 0) return
  if (Date.now() - lastWrite < REFRESH_MS) return
  lastRead = Date.now()
  void load()
}
const refresh = setInterval(reload, REFRESH_MS)
document.addEventListener('visibilitychange', reload)
document.addEventListener('click', copyCode)
onUnmounted(() => {
  clearInterval(refresh)
  document.removeEventListener('visibilitychange', reload)
  document.removeEventListener('click', copyCode)
})

// The global pause (stop-and-recovery.md); kill also stops every agent working now.
async function setPaused(action: 'pause' | 'kill' | 'resume'): Promise<void> {
  try {
    await call(
      `/api/engine/${action === 'resume' ? 'resume' : 'pause'}`,
      sendJson('POST', { kill: action === 'kill' }),
    )
    paused.value = action !== 'resume'
    error.value = ''
  } catch (e) {
    toast.add({ title: messageOf(e), color: 'error' })
  }
}

// A form opened again starts empty, not with what was typed and left last time.
watch(open, (isOpen) => {
  if (!isOpen) return
  title.value = ''
  body.value = ''
})

async function create(): Promise<void> {
  saving.value = true
  try {
    const item = await call<Item>(
      '/api/items',
      sendJson('POST', { title: title.value, body: toStoredMarkdown(body.value) }),
    )
    // Not a reload: the board may lag behind writes (Jira search index). A read of the board
    // can also land while the create is still on its way and list the item already.
    put(item)
    remember(item, item.ref, undefined)
    wrote()
    title.value = ''
    body.value = ''
    error.value = ''
    open.value = false
    if (!shows(item))
      toast.add({ title: `${item.ref} was created, but your filter hides it`, color: 'info' })
  } catch (e) {
    toast.add({ title: messageOf(e), color: 'error' })
  } finally {
    saving.value = false
  }
}

// A board whose items came from issues closes one when its item reaches done, and the person
// says what goes on it, the agents' summary offered as a draft: plenty of people would rather
// not see an AI's words on their issues (D158).
const sourced = ref(false)
const closing = ref<{
  item: Item
  to: string
  issue: { name: string; url: string }
  text: string
}>()
const closingOpen = computed({
  get: () => closing.value !== undefined,
  set: (isOpen: boolean) => {
    if (!isOpen) closing.value = undefined
  },
})
async function closeIssue(): Promise<void> {
  const asked = closing.value
  if (asked === undefined) return
  closing.value = undefined
  await move(asked.item, asked.to, asked.text)
  for (const page of lists()) void page.load()
}

// Undo and Redo on the board (D222): moves, order and assignees, until the page is read again.
// Not a move that closed an issue: what was left on it stays.
const steps = undoSteps(async (task) => (await task()) !== false)
// Where a card is: its column, and the card it sits next to there.
interface Spot {
  status: string
  place?: { before: string } | { after: string }
}
function spotOf(ref: string): Spot | undefined {
  for (const { status, items } of columns.value) {
    const at = items.findIndex((i) => i.ref === ref)
    if (at < 0) continue
    const [next, last] = [items[at + 1], items[at - 1]]
    if (next) return { status, place: { before: next.ref } }
    return last ? { status, place: { after: last.ref } } : { status }
  }
  return undefined
}
async function sendTo(ref: string, from: Spot, to: Spot): Promise<boolean> {
  const item = allItems.value.find((i) => i.ref === ref)
  if (item?.status !== from.status) {
    toast.add({ title: `${ref} has moved since, so it was left where it is`, color: 'warning' })
    return false
  }
  if (item.status !== to.status && !(await move(item, to.status))) return false
  // The card it sat next to may be gone by now: then the column is what counts.
  if (to.place) await rank(item, to.place)
  return true
}
function undoable(ref: string, act: () => Promise<boolean>): Promise<void> {
  const from = spotOf(ref)
  return steps.record(
    act().then((ok) => {
      const to = spotOf(ref)
      return ok && from && to
        ? { undo: () => sendTo(ref, to, from), redo: () => sendTo(ref, from, to) }
        : undefined
    }),
  )
}
function onKey(e: KeyboardEvent): void {
  const which = undoKey(e)
  if (
    which === undefined ||
    !mayChange.value ||
    shownView.value !== 'board' ||
    isTyping(e) ||
    isCovered()
  )
    return
  e.preventDefault()
  void steps[which]()
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))

// Whether it went through.
async function move(item: Item, to: string, chosen?: string): Promise<boolean> {
  if (item.status === to || pending.value.includes(item.ref)) return false
  if (sourced.value && to === doneStatus.value && chosen === undefined) {
    try {
      const found = await call<{ issue: { name: string; url: string }; draft: string }>(
        `/api/items/${encodeURIComponent(item.ref)}/closing`,
      )
      // The detail's overlay would sit over this one; the decision is made, as an Accept is.
      detailOpen.value = false
      closing.value = { item, to, issue: found.issue, text: found.draft }
      return false
    } catch (e) {
      // 404: a card made on the board, with no issue to close.
      if (!(e instanceof ApiError && e.status === 404)) {
        toast.add({ title: messageOf(e), color: 'error' })
        return false
      }
    }
  }
  // Opened from another page and off the board, e.g. in the backlog: moved where it is, not put on
  // the board, which the next read would only take off again.
  if (!allItems.value.some((i) => i.ref === item.ref)) {
    try {
      await call<Item>(
        `/api/items/${item.ref}/transition`,
        sendJson('POST', {
          from: item.status,
          to,
          ...(chosen === undefined ? {} : { closing: chosen }),
        }),
      )
      detailOpen.value = false
      toast.add({ title: `${item.ref} moved to ${statusName(to)}`, color: 'success' })
      wrote()
      return true
    } catch (e) {
      toast.add({ title: messageOf(e), color: 'error' })
      return false
    }
  }
  pending.value.push(item.ref)
  // The days were spent where it was, not where it goes.
  delete stale.value[item.ref]
  // Moved right away: a Jira move takes a few seconds and the card should not sit still.
  place({ ...item, status: to })
  try {
    // Not a reload, for the same reason as create.
    const moved = await call<Item>(
      `/api/items/${item.ref}/transition`,
      sendJson('POST', {
        from: item.status,
        to,
        ...(chosen === undefined ? {} : { closing: chosen }),
      }),
    )
    place(moved)
    remember(moved, item.ref, item)
    error.value = ''
    return true
  } catch (e) {
    if (e instanceof ApiError && e.status === 409 && e.data.item) {
      const now = e.data.item
      place(now)
      const column = columns.value.find((c) => c.status === now.status)
      toast.add({
        title: `${now.ref} was just moved by someone else`,
        description: column
          ? `It is in ${column.displayName} now. Move it again if you still want to.`
          : `Its status is ${now.status}, which is not on this board.`,
        color: 'warning',
      })
      return false
    }
    place(item)
    toast.add({ title: messageOf(e), color: 'error' })
    return false
  } finally {
    pending.value = pending.value.filter((r) => r !== item.ref)
    wrote()
  }
}

function drop(to: string): void {
  const item = dragging.value
  const at = slot.value
  const place = at && { [at.side]: at.ref }
  if (item && item.status === to && place) void undoable(item.ref, () => rank(item, place))
  else if (item && item.status !== to)
    // Started before dragging is cleared: move places the card before its first await, and a
    // card still in hand does not fly.
    void undoable(item.ref, async () => {
      const moved = await move(item, to)
      // Moved, it went to the bottom of the column; then where it was dropped.
      if (place && columnOf(columns.value).get(item.ref) === to) await rank(item, place)
      return moved
    })
  dragging.value = undefined
  over.value = undefined
  slot.value = undefined
}

// The card goes there on the board at once, then the tracker is told (D115).
async function rank(item: Item, place: { before?: string; after?: string }): Promise<boolean> {
  const anchor = place.before ?? place.after
  const column = columns.value.find((c) => c.items.some((i) => i.ref === item.ref))
  if (!column || anchor === undefined || anchor === item.ref) return false
  const card = column.items.find((i) => i.ref === item.ref)
  const rest = column.items.filter((i) => i.ref !== item.ref)
  const at = rest.findIndex((i) => i.ref === anchor)
  if (!card || at < 0) return false
  rest.splice(place.before !== undefined ? at : at + 1, 0, card)
  column.items = rest
  pending.value.push(item.ref)
  try {
    await call(`/api/items/${item.ref}/rank`, sendJson('POST', place))
    return true
  } catch (e) {
    toast.add({ title: messageOf(e), color: 'error' })
    void load()
    return false
  } finally {
    pending.value = pending.value.filter((r) => r !== item.ref)
    wrote()
  }
}

// Near either edge while dragging, the board scrolls, so a column out of view can be reached.
function edgeScroll(e: DragEvent): void {
  const el = boardEl.value
  if (!el || !dragging.value) return
  const { left, right } = el.getBoundingClientRect()
  if (e.clientX < left + 80) el.scrollLeft -= 24
  else if (e.clientX > right - 80) el.scrollLeft += 24
}

function updated(item: Item): void {
  for (const page of lists()) page.follow(item.ref, item)
  const before = allItems.value.find((i) => i.ref === item.ref)
  // Edited from another page while off the board: it stays off it.
  if (before !== undefined) {
    remember(item, item.ref, before)
    place(item)
  }
  wrote()
}

function deleted(ref: string): void {
  for (const page of lists()) page.follow(ref, undefined)
  remember(
    null,
    ref,
    allItems.value.find((i) => i.ref === ref),
  )
  for (const column of columns.value) column.items = column.items.filter((i) => i.ref !== ref)
  wrote()
}

// Out of the way rather than gone: History keeps it to restore, as does the toast's Undo. Here
// rather than in the detail, which is gone once another card is opened.
function archived(ref: string, stopped: boolean): void {
  toast.add({
    title: `Archived ${ref}`,
    ...(stopped ? { description: 'Its agent stopped.' } : {}),
    color: 'success',
    actions: [{ label: 'Undo', onClick: () => void unarchive(ref) }],
  })
  deleted(ref)
  backlogRound.value++
}
async function unarchive(ref: string): Promise<void> {
  try {
    await call('/api/archived/restore', sendJson('POST', { refs: [ref] }))
  } catch (e) {
    toast.add({ title: messageOf(e), color: 'error' })
    return
  }
  // Archiving it was our own write, which would keep it off the board a minute.
  recent.delete(ref)
  void load()
  void roadmapPage.value?.load()
  backlogRound.value++
}

// dragleave also fires when the pointer moves onto a card inside the column.
function leave(e: DragEvent, status: string): void {
  const column = e.currentTarget as Node
  if (over.value === status && !column.contains(e.relatedTarget as Node | null)) {
    over.value = undefined
    slot.value = undefined
  }
}

// Same storage key and values as Nuxt UI's color-mode plugin (VueUse useDark), which reads
// them on the next load.
const SCHEME_KEY = 'vueuse-color-scheme'
function initialDark(): boolean {
  let stored: string | null = null
  try {
    stored = localStorage.getItem(SCHEME_KEY)
  } catch {
    // Storage blocked: follow the system.
  }
  if (stored === 'dark' || stored === 'light') return stored === 'dark'
  return matchMedia('(prefers-color-scheme: dark)').matches
}
const dark = ref(initialDark())

function toggleTheme(e: MouseEvent): void {
  const apply = (): void => {
    dark.value = !dark.value
    document.documentElement.classList.toggle('dark', dark.value)
    try {
      localStorage.setItem(SCHEME_KEY, dark.value ? 'dark' : 'light')
    } catch {
      // Storage blocked: the switch lasts until the page reloads.
    }
  }
  const root = document.documentElement.style
  root.setProperty('--reveal-x', `${e.clientX}px`)
  root.setProperty('--reveal-y', `${e.clientY}px`)
  if (!canAnimate()) return apply()
  // Marks the reveal as this switch's, so a card's flight never plays it.
  const html = document.documentElement
  html.classList.add('theme-switch')
  void document
    .startViewTransition(apply)
    .finished.finally(() => html.classList.remove('theme-switch'))
}

async function start(): Promise<void> {
  try {
    auth.value = await call<AuthState>('/api/auth/state')
  } catch (e) {
    error.value = messageOf(e)
    auth.value = { mode: 'none', needsSetup: false }
  }
  if (signedIn.value) await openBoard()
}

// The board in the address when this person sees it, else their first (D155).
// Set once the board is picked: a page that reads it on opening, as History or Roadmap opened
// straight from ?view= without ?board=, waits for it rather than asking an empty board id.
const boardKnown = ref(false)
async function openBoard(): Promise<void> {
  try {
    boards.value = (await call<{ boards: Board[] }>('/api/boards')).boards
  } catch (e) {
    error.value = messageOf(e)
    return
  }
  const first = boards.value[0]
  if (first === undefined) {
    error.value = 'There is no board you can see: ask an admin to add you to one.'
    return
  }
  const there = boards.value.some((b) => b.id === currentBoard())
  // The board on the page was removed: another is a page of its own, as when one is picked.
  if (!there && boardKnown.value) {
    location.assign(boardLink(first.id))
    return
  }
  showBoard(there ? currentBoard() : first.id)
  boardKnown.value = true
  await Promise.all([load(), loadPeople(), loadPlaces()])
}

function enter(me: Account): void {
  if (auth.value) auth.value = { ...auth.value, needsSetup: false, me }
  void openBoard()
}

onMounted(start)
</script>

<template>
  <!-- Toasts at the top: the assistant's button holds the bottom right (D205). -->
  <UApp :toaster="{ position: 'top-right' }">
    <SignIn v-if="auth && !signedIn" :state="auth" @signed-in="enter" />
    <template v-else-if="auth">
      <div class="flex h-screen flex-col bg-muted">
        <header class="flex items-center justify-between px-6 pt-5 pb-3">
          <h1
            class="flex min-w-0 items-center gap-3 text-2xl font-extrabold tracking-tight text-highlighted"
            style="font-stretch: 78%"
          >
            <!-- The logo itself, not a button to look at: back to the board from any page. -->
            <UTooltip text="Go to the board" :delay-duration="100">
              <button
                type="button"
                class="flex shrink-0 cursor-pointer items-center gap-3 rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
                @click="showView('board')"
              >
                <SouzuMark class="h-7 w-auto shrink-0" />
                <!-- On a phone the mark alone, so the buttons fit on one line. -->
                <span class="sr-only sm:not-sr-only">Souzu</span>
              </button>
            </UTooltip>
            <UDropdownMenu
              v-if="boards.length > 1 && shownBoard"
              :items="boardItems"
              :content="{ align: 'end' }"
            >
              <!-- A long name gives way on a phone, so the buttons beside it still fit. -->
              <UButton
                :label="shownBoard.name"
                aria-label="Board"
                color="neutral"
                variant="ghost"
                trailing-icon="i-lucide-chevrons-up-down"
                class="max-w-36 min-w-0 text-base font-semibold sm:max-w-none"
                :ui="{ label: 'truncate' }"
              />
            </UDropdownMenu>
          </h1>
          <span class="flex items-center gap-2">
            <USelectMenu
              v-if="people.length > 0"
              v-model="picked"
              :items="pickable"
              value-key="value"
              multiple
              clear
              placeholder="Everyone"
              :search-input="{ placeholder: 'Search people' }"
              :content="{ align: 'end' }"
              :variant="shownFor.length > 0 ? 'soft' : 'outline'"
              :ui="{
                base:
                  shownFor.length > 0
                    ? 'py-1 max-sm:pe-1 bg-primary/10 hover:bg-primary/15 focus:bg-primary/15'
                    : 'max-sm:px-0',
                leading: 'max-sm:ps-1.5',
                placeholder: 'max-sm:sr-only',
                trailing: 'max-sm:hidden',
                content: 'min-w-48',
              }"
              :class="shownFor.length > 0 ? 'w-44 max-sm:w-auto' : 'w-44 max-sm:size-8'"
            >
              <template v-if="shownFor.length === 0" #leading>
                <UIcon name="i-lucide-users" class="size-5 shrink-0 text-dimmed" />
              </template>
              <template v-if="shownFor.length > 0" #default>
                <span class="sr-only">{{ pickedFaces.map((p) => p.label).join(', ') }}</span>
                <UAvatarGroup :max="3" size="xs" :ui="{ base: '-me-2' }">
                  <UAvatar v-for="p in pickedFaces" :key="p.value" v-bind="p.avatar" />
                </UAvatarGroup>
              </template>
              <!-- A phone's header has no room for the clear button beside the faces. -->
              <template v-if="picked.length > 0" #content-bottom>
                <div class="border-t border-default p-1 sm:hidden">
                  <UButton
                    label="Clear"
                    icon="i-lucide-x"
                    color="neutral"
                    variant="ghost"
                    block
                    @click="picked = []"
                  />
                </div>
              </template>
            </USelectMenu>
            <!-- One menu, not a button per page, so the header still fits on a phone. -->
            <UDropdownMenu :items="viewItems" :content="{ align: 'end' }">
              <UButton
                :label="VIEWS[shownView].label"
                :icon="VIEWS[shownView].icon"
                aria-label="View"
                color="neutral"
                variant="outline"
                trailing-icon="i-lucide-chevron-down"
                :ui="NARROW_ICON"
              />
            </UDropdownMenu>
            <CompleteSprint
              v-if="completing"
              v-model:open="completeOpen"
              :sprint="completing.sprint"
              :unfinished="completing.unfinished"
              :working="completing.working"
              @completed="completed"
            />
            <UBadge v-if="!mayChange" label="View only" color="neutral" variant="subtle" />
            <UButton
              v-else-if="paused"
              label="Resume"
              icon="i-lucide-play"
              color="neutral"
              variant="outline"
              :ui="NARROW_ICON"
              @click="setPaused('resume')"
            />
            <UDropdownMenu
              v-else
              :content="{ align: 'end' }"
              :ui="{ itemLeadingIcon: 'size-4' }"
              :items="[
                { label: 'Pause', onSelect: () => setPaused('pause') },
                {
                  label: 'Pause and stop all agents',
                  color: 'error',
                  onSelect: () => setPaused('kill'),
                },
              ]"
            >
              <UButton
                label="Pause"
                icon="i-lucide-pause"
                color="neutral"
                variant="outline"
                trailing-icon="i-lucide-chevron-down"
                :ui="NARROW_ICON"
              />
            </UDropdownMenu>
            <UModal
              v-model:open="turnOnOpen"
              title="Turn on the backlog?"
              description="This turns the backlog on in the tracker, for everyone on its project. Every item stays on the board; you can then keep items off it in the backlog."
            >
              <template #footer>
                <span class="ms-auto flex gap-2">
                  <UButton
                    label="Cancel"
                    color="neutral"
                    variant="ghost"
                    @click="turnOnOpen = false"
                  />
                  <UButton label="Turn on" :loading="turningOn" @click="turnOnBacklog" />
                </span>
              </template>
            </UModal>
            <UModal
              v-model:open="open"
              title="New item"
              :dismissible="false"
              :ui="{ content: 'sm:max-w-3xl' }"
            >
              <template #body>
                <!-- Only the title is a form, so Enter there creates the item; the editor toolbar
                 buttons would submit a form around them. -->
                <div class="flex flex-col gap-4">
                  <form @submit.prevent="create">
                    <UFormField label="Title" required>
                      <UInput v-model="title" required autofocus class="w-full" />
                    </UFormField>
                  </form>
                  <div class="flex flex-col gap-1">
                    <span class="text-sm font-medium">Description</span>
                    <MarkdownEditor v-model="body" label="Description" size="medium" numbered />
                  </div>
                  <UButton
                    label="Create"
                    :loading="saving"
                    :disabled="title.trim() === ''"
                    class="self-end"
                    @click="create"
                  />
                </div>
              </template>
            </UModal>
            <UModal
              v-model:open="closingOpen"
              :title="`Close ${closing?.issue.name ?? 'the issue'}`"
              description="Done closes its issue. What is here goes on it as a comment: change it, write your own, or empty it to close without one."
              :ui="{ content: 'sm:max-w-2xl' }"
            >
              <template #body>
                <div v-if="closing" class="flex flex-col gap-2">
                  <ULink :to="closing.issue.url" target="_blank" class="text-sm text-muted">
                    {{ closing.issue.url }}
                  </ULink>
                  <UFormField label="Comment">
                    <UTextarea
                      v-model="closing.text"
                      placeholder="No comment"
                      :rows="8"
                      autoresize
                      class="w-full"
                    />
                  </UFormField>
                </div>
              </template>
              <template #footer>
                <span class="ms-auto flex gap-2">
                  <UButton
                    label="Cancel"
                    color="neutral"
                    variant="ghost"
                    @click="closingOpen = false"
                  />
                  <UButton label="Close issue" @click="closeIssue" />
                </span>
              </template>
            </UModal>
            <UTooltip
              v-if="canNotify"
              :text="
                notifying
                  ? 'Notifying you when something waits on you: turn off'
                  : 'Notify me when something waits on me'
              "
              :delay-duration="100"
            >
              <UButton
                :icon="notifying ? 'i-lucide-bell-ring' : 'i-lucide-bell-off'"
                :aria-label="notifying ? 'Turn notifications off' : 'Turn notifications on'"
                :aria-pressed="notifying"
                color="neutral"
                variant="ghost"
                @click="toggleNotify"
              />
            </UTooltip>
            <UTooltip
              :text="dark ? 'Switch to light mode' : 'Switch to dark mode'"
              :delay-duration="100"
            >
              <UButton
                :icon="dark ? 'i-lucide-sun' : 'i-lucide-moon'"
                :aria-label="dark ? 'Switch to light mode' : 'Switch to dark mode'"
                color="neutral"
                variant="ghost"
                @click="toggleTheme"
              />
            </UTooltip>
            <UDropdownMenu v-if="editsFlow" :items="settingsItems" :content="{ align: 'end' }">
              <UButton
                icon="i-lucide-settings"
                aria-label="Settings"
                color="neutral"
                variant="ghost"
              />
            </UDropdownMenu>
            <Settings v-if="editsFlow" v-model:open="settingsOpen" @saved="load" />
            <ImportJira
              v-if="editsFlow"
              v-model:open="importJiraOpen"
              :stations="columns.map((c) => ({ id: c.status, name: c.displayName }))"
              @imported="
                () => {
                  void load()
                  void loadPlaces()
                  void roadmapPage?.refresh()
                  backlogRound++
                  statisticsRound++
                }
              "
            />
            <Tracker
              v-if="isAdmin"
              v-model:open="trackerOpen"
              @saved="
                () => {
                  void load()
                  void loadPeople()
                  backlogRound++
                  statisticsRound++
                  roadmapRound++
                }
              "
            />
            <Planning
              v-if="isAdmin"
              v-model:open="planningOpen"
              @saved="
                () => {
                  void load()
                  // Sprints turned on or off change what these pages hold (D202, D235).
                  backlogRound++
                  statisticsRound++
                }
              "
            />
            <Store v-if="isAdmin" v-model:open="storeOpen" />
            <Agents v-if="isAdmin" v-model:open="agentsOpen" />
            <Assistant v-if="isAdmin" v-model:open="assistantOpen" />
            <AssistantChat v-if="mayChange" />
            <Repositories v-if="isAdmin" v-model:open="reposOpen" />
            <General v-if="isAdmin" v-model:open="generalOpen" />
            <ExportSettings v-if="isAdmin" v-model:open="exportOpen" />
            <ImportSettings v-if="isAdmin" v-model:open="importOpen" />
            <Boards
              v-if="isAdmin"
              v-model:open="boardsOpen"
              :signs-in="auth.mode !== 'none'"
              @saved="openBoard"
            />
            <Accounts
              v-if="isAdmin && auth.me"
              v-model:open="accountsOpen"
              :me="auth.me"
              :keeps-accounts="auth.mode === 'builtin'"
            />
            <AccountMenu v-if="auth.mode !== 'none' && auth.me" :me="auth.me" :mode="auth.mode" />
          </span>
        </header>

        <main class="flex min-h-0 flex-1 flex-col px-6 pt-2 pb-2">
          <UAlert v-if="error" color="error" variant="subtle" :title="error" class="mb-4" />
          <UAlert
            v-if="paused"
            color="warning"
            variant="subtle"
            title="The engine is paused: no agent starts on any item until you resume it."
            class="mb-4"
          />
          <UAlert
            v-if="blockedAgents.length > 0"
            color="error"
            variant="subtle"
            :title="`${blockedAgents.length === 1 ? 'Agent' : 'Agents'} ${blockedAgents.join(', ')} ${blockedAgents.length === 1 ? 'has' : 'have'} a setup error, so ${blockedAgents.length === 1 ? 'its' : 'their'} rules start nothing until it is fixed.`"
            :actions="isAdmin ? [{ label: 'Open Agents', onClick: () => (agentsOpen = true) }] : []"
            class="mb-4"
          />
          <UAlert
            v-if="unmatched.length > 0"
            color="warning"
            variant="subtle"
            :title="`No agent starts yet: ${unmatchedNames} ${unmatched.length === 1 ? 'has' : 'have'} no status in the tracker.`"
            description="To only follow the cards here, you can leave it so. To let agents work, match each one on the Workflow page."
            :actions="
              editsFlow ? [{ label: 'Open Workflow', onClick: () => (settingsOpen = true) }] : []
            "
            class="mb-4"
          />

          <UAlert
            v-if="shownView === 'board' && sprints?.length === 0 && !upcoming"
            color="neutral"
            variant="subtle"
            title="No sprint is under way or planned, so the board is empty and agents wait."
            :actions="
              onBacklog ? [] : [{ label: 'Open the backlog', onClick: () => showView('backlog') }]
            "
            class="mb-4"
          />
          <!-- The sprint the columns hold, as a strip in the primary tint above them, the colour of
               the board's planning (New item wears it too), turning to the error tint once it ran
               past its end. The Backlog page shows it in its own section instead. -->
          <div
            v-for="sprint in shownView === 'board' ? (sprints ?? []) : []"
            :key="sprint.id"
            class="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-4 py-2.5"
            :class="
              timeLeft(sprint.endDate, new Date()).over
                ? 'border-error/25 bg-error/10 text-error'
                : 'border-primary/20 bg-primary/10 text-primary'
            "
          >
            <!-- One line on a phone, whatever is in it: a long name breaks inside its own room. -->
            <div class="flex min-w-0 basis-full items-center gap-x-3 sm:contents">
              <UIcon name="i-lucide-flag" class="size-4 shrink-0" />
              <span class="min-w-0 text-[15px] font-semibold">{{ sprint.name }}</span>
              <UBadge
                :label="timeLeft(sprint.endDate, new Date()).text"
                :color="timeLeft(sprint.endDate, new Date()).over ? 'error' : 'neutral'"
                :variant="timeLeft(sprint.endDate, new Date()).over ? 'outline' : 'subtle'"
                class="shrink-0 sm:order-2"
              />
              <CompleteSprintButton
                v-if="editsFlow"
                class="ms-auto sm:order-4"
                :loading="asking"
                @click="askToComplete(sprint)"
              />
            </div>
            <span
              v-if="sprint.startDate && sprint.endDate"
              class="text-sm text-muted max-sm:basis-full max-sm:ps-7 max-sm:text-xs sm:order-1"
            >
              {{ new Date(sprint.startDate).toLocaleDateString() }} –
              {{ new Date(sprint.endDate).toLocaleDateString() }}
            </span>
            <span
              v-if="sprint.goal"
              class="min-w-0 text-sm text-muted max-sm:basis-full max-sm:ps-7 sm:order-3 sm:flex-[1_1_10rem] sm:truncate"
            >
              {{ sprint.goal }}
            </span>
          </div>
          <!-- The next one, whose cards the columns hold while none is under way (D234): dashed, as
               it is a plan still, with what makes it real at the end. -->
          <div
            v-if="shownView === 'board' && upcoming"
            class="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-dashed border-primary/40 px-4 py-2.5"
          >
            <div class="flex min-w-0 basis-full items-center gap-x-3 sm:contents">
              <UIcon name="i-lucide-flag" class="size-4 shrink-0 text-primary" />
              <span class="min-w-0 text-[15px] font-semibold text-primary">{{
                upcoming.name
              }}</span>
              <UBadge label="Not started" color="neutral" variant="subtle" class="shrink-0" />
              <UButton
                v-if="editsFlow"
                label="Start sprint"
                size="sm"
                class="ms-auto shrink-0 sm:order-2"
                @click="startOpen = true"
              />
            </div>
            <span class="text-sm text-muted max-sm:ps-7 max-sm:text-xs sm:order-1"
              >Up next. Agents wait until it starts.</span
            >
          </div>
          <StartSprint
            v-if="startOpen && upcoming"
            v-model:open="startOpen"
            :sprint="upcoming"
            @started="load"
          />
          <History
            v-if="shownView === 'history' && boardKnown"
            ref="historyPage"
            :key="backlogRound"
            @changed="load"
            @open="openDetail"
          />
          <Roadmap
            v-if="shownView === 'roadmap' && boardKnown"
            ref="roadmapPage"
            :key="roadmapRound"
            :names="stationNames"
            :colour="statusColour"
            @open="openDetail"
          />
          <Statistics
            v-if="shownView === 'statistics' && boardKnown"
            :key="statisticsRound"
            :names="stationNames"
            :colour="statusColour"
            @open="(ref) => openDetail({ ref })"
          />
          <Backlog
            v-if="onBacklog"
            ref="backlogPage"
            :key="backlogRound"
            :plans="editsFlow"
            :names="stationNames"
            :colour="statusColour"
            @changed="load"
            :asking="asking"
            @complete="askToComplete"
            @open="openDetail"
          />
          <p
            v-if="!loaded && !error && shownView === 'board'"
            class="flex items-center gap-2 text-sm text-muted"
          >
            <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />
            Loading the board…
          </p>
          <BoardFilter
            v-if="loaded && shownView === 'board'"
            v-model="cardFilter"
            :places="places"
            :items="allItems"
          />
          <div
            v-show="shownView === 'board'"
            ref="boardEl"
            class="scrollbar-always flex min-h-0 flex-1 items-stretch gap-4 overflow-x-auto pb-3"
            @dragover="edgeScroll"
          >
            <section
              v-for="column in shownColumns"
              :key="column.status"
              :aria-labelledby="`column-${column.status}`"
              class="flex min-h-0 w-72 shrink-0 flex-col gap-2 overflow-y-auto rounded-2xl px-2.5 pb-2.5 transition-[background-color,box-shadow] duration-200"
              :class="
                target === column.status
                  ? 'bg-primary/10 ring-2 ring-primary ring-inset'
                  : 'bg-(--lane)'
              "
              @dragenter.prevent="over = column.status"
              @dragleave="leave($event, column.status)"
              @dragover.prevent
              @drop.prevent="drop(column.status)"
            >
              <!-- Each column scrolls on its own under its title, so the page never does. New item
                   stays up there with the title, however far the cards are scrolled. -->
              <div class="sticky top-0 z-10 bg-inherit">
                <h2
                  class="flex items-center justify-between bg-inherit px-1.5 pt-3.5 pb-1 text-[15px] font-semibold"
                >
                  <span class="flex items-center gap-1.5">
                    <UTooltip
                      v-if="column.handledBy"
                      :text="HANDLED_BY[column.handledBy].hint"
                      :delay-duration="100"
                    >
                      <span
                        role="img"
                        :aria-label="HANDLED_BY[column.handledBy].hint"
                        class="flex cursor-help"
                      >
                        <UIcon
                          :name="HANDLED_BY[column.handledBy].icon"
                          class="size-4"
                          :class="HANDLED_BY[column.handledBy].color"
                        />
                      </span>
                    </UTooltip>
                    <span :id="`column-${column.status}`">{{ column.displayName }}</span>
                  </span>
                  <span class="flex items-center gap-1">
                    <UModal
                      v-if="mayChange && column.status === doneStatus && column.total > 0"
                      v-model:open="clearOpen"
                      :title="`Clear ${column.displayName}?`"
                      :description="`The ${column.total} cards in it leave the board for everyone. They stay in the tracker, and Show brings them back.`"
                    >
                      <UButton
                        icon="i-lucide-eraser"
                        :aria-label="`Clear ${column.displayName}`"
                        color="neutral"
                        variant="ghost"
                        size="xs"
                      />
                      <template #footer>
                        <span class="ms-auto flex gap-2">
                          <UButton
                            label="Cancel"
                            color="neutral"
                            variant="ghost"
                            @click="clearOpen = false"
                          />
                          <UButton label="Clear" @click="clearDone(false)" />
                        </span>
                      </template>
                    </UModal>
                    <span class="text-sm font-medium text-dimmed">{{
                      column.items.length === column.total
                        ? column.total
                        : `${column.items.length} of ${column.total}`
                    }}</span>
                  </span>
                </h2>
                <!-- The same dashed outline as the Backlog page's add field: a place to add, not a card. -->
                <UButton
                  v-if="mayChange && column.status === entryStatus"
                  label="New item"
                  icon="i-lucide-plus"
                  variant="ghost"
                  class="mb-2 w-full rounded-lg border border-dashed border-primary/40 hover:border-primary/70"
                  @click="open = true"
                />
              </div>
              <TransitionGroup name="card" tag="div" class="flex flex-col gap-2">
                <article
                  v-for="item in column.items"
                  :key="item.ref"
                  :aria-label="item.title"
                  :style="{ viewTransitionName: flightName(item.ref) }"
                  :draggable="mayChange && !pending.includes(item.ref)"
                  class="card-frame relative rounded-[calc(var(--radius-xl)+1.5px)] p-[1.5px] transition-colors duration-150"
                  :class="{
                    'opacity-60': pending.includes(item.ref),
                    'agent-ring': running.includes(item.ref),
                    'agent-ring-stopping': stopping.includes(item.ref),
                    'agent-failed': failed[item.ref] && !running.includes(item.ref),
                  }"
                  @dragstart="dragging = item"
                  @dragover="slotAt($event, item)"
                  @dragend="((dragging = undefined), (over = undefined), (slot = undefined))"
                >
                  <!-- Where it lands, in the middle of the gap: below one card is above the next. -->
                  <span
                    v-if="slot?.ref === item.ref"
                    aria-hidden="true"
                    class="pointer-events-none absolute inset-x-1 h-0.5 rounded-full bg-primary"
                    :class="slot.side === 'before' ? '-top-[5px]' : '-bottom-[5px]'"
                  />
                  <div
                    class="relative rounded-xl bg-default p-3 shadow-[0_1px_2px_rgb(22_26_46/0.06)]"
                  >
                    <!-- With everything on at once the badges drop a line rather than break the ref. -->
                    <div class="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                      <p class="flex min-h-5 items-center gap-2 text-xs text-muted">
                        <span class="font-medium whitespace-nowrap text-dimmed">{{
                          item.ref
                        }}</span>
                        <UBadge
                          v-if="waitingOn(item.ref).length > 0"
                          label="Waiting for you"
                          icon="i-lucide-hand"
                          color="warning"
                          variant="subtle"
                          size="sm"
                        />
                        <UBadge
                          v-else-if="running.includes(item.ref)"
                          :label="stopping.includes(item.ref) ? 'Stopping' : 'Running'"
                          :color="stopping.includes(item.ref) ? 'error' : 'primary'"
                          variant="subtle"
                          size="sm"
                        />
                        <UTooltip
                          v-if="failed[item.ref] && !running.includes(item.ref)"
                          :text="`Rule ${failed[item.ref]?.rule} moved it here. Open it to see why.`"
                          :delay-duration="100"
                        >
                          <UBadge
                            :label="
                              failed[item.ref]?.outcome === 'max_attempts'
                                ? `Gave up after ${failed[item.ref]?.attempts} tries`
                                : 'Failed'
                            "
                            icon="i-lucide-circle-x"
                            color="error"
                            variant="subtle"
                            size="sm"
                            class="relative z-10"
                          />
                        </UTooltip>
                        <UBadge
                          v-if="item.labels.includes(holdLabel)"
                          label="On hold"
                          color="warning"
                          variant="subtle"
                          size="sm"
                        />
                        <UBadge
                          v-if="tasks[item.ref]"
                          :label="`${tasks[item.ref]?.done}/${tasks[item.ref]?.total} tasks`"
                          color="neutral"
                          variant="outline"
                          size="sm"
                        />
                      </p>
                      <span class="ms-auto flex shrink-0 items-center gap-1">
                        <DueBadge
                          v-if="item.dueDate"
                          :day="item.dueDate"
                          :done="item.status === doneStatus"
                        />
                        <StaleBadge
                          v-if="stale[item.ref] !== undefined"
                          :days="stale[item.ref]!"
                          :status="column.displayName"
                        />
                      </span>
                    </div>
                    <!-- Its ::after covers the whole card, so a click anywhere opens the item while
                     keyboard users still get one focusable button; moving without dragging is
                     in the item's own More menu. -->
                    <button
                      type="button"
                      class="mt-1 cursor-pointer text-left leading-snug font-semibold text-highlighted after:absolute after:inset-0 after:rounded-xl hover:text-primary focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-primary"
                      @click="openDetail(item)"
                    >
                      {{ item.title }}
                    </button>
                    <div
                      v-if="
                        item.epic ||
                        people.length > 0 ||
                        item.assignee !== undefined ||
                        (item.estimate !== undefined && estimates.length > 0)
                      "
                      class="mt-2 flex min-h-6 items-center justify-between gap-2"
                    >
                      <UBadge
                        v-if="item.epic"
                        :label="item.epic.title"
                        color="neutral"
                        variant="outline"
                        size="sm"
                        :class="['flex w-fit min-w-0', epicColour(item.epic.ref)]"
                      />
                      <span v-else />
                      <span class="flex shrink-0 items-center gap-1.5">
                        <EstimateBadge
                          v-if="item.estimate !== undefined && estimates.length > 0"
                          :points="item.estimate"
                        />
                        <!-- Above the title button's overlay, so a click here picks a person
                           instead of opening the item. -->
                        <UTooltip
                          v-if="people.length > 0 || item.assignee !== undefined"
                          :text="cardPerson(item)"
                          :delay-duration="100"
                        >
                          <USelectMenu
                            v-if="mayChange && people.length > 0"
                            :model-value="item.assignee ?? UNASSIGNED"
                            :items="pickable"
                            value-key="value"
                            :search-input="{ placeholder: 'Search people' }"
                            :content="{ align: 'end' }"
                            variant="none"
                            :aria-label="`Assignee: ${cardPerson(item)}`"
                            :ui="{
                              base: 'p-0 rounded-full',
                              trailing: 'hidden',
                              content: 'min-w-48',
                            }"
                            class="relative z-10 shrink-0"
                            @update:model-value="(v) => assignCard(item, String(v))"
                          >
                            <UAvatar
                              v-bind="cardFace(item)"
                              size="xs"
                              :class="item.assignee === undefined ? 'opacity-50' : ''"
                            />
                          </USelectMenu>
                          <UAvatar
                            v-else
                            v-bind="cardFace(item)"
                            size="xs"
                            class="relative z-10 shrink-0"
                          />
                        </UTooltip>
                      </span>
                    </div>
                  </div>
                </article>
              </TransitionGroup>
              <p
                v-if="column.status === doneStatus && cleared > 0"
                class="flex items-center justify-between px-1.5 text-sm text-muted"
              >
                {{ cleared }} cleared
                <UButton
                  v-if="mayChange"
                  label="Show"
                  color="neutral"
                  variant="link"
                  size="xs"
                  @click="clearDone(true)"
                />
              </p>
              <div
                v-if="target === column.status"
                class="rounded-md border-2 border-dashed border-primary p-3 text-center text-sm text-primary"
              >
                Drop here
              </div>
            </section>
          </div>
        </main>
      </div>
      <!-- Keyed: each item gets a fresh editor, whose image extension is bound to its ref. -->
      <ItemDetail
        v-if="detailRef && columns.length > 0"
        :key="detailRef"
        v-model:open="detailOpen"
        :item-ref="detailRef"
        :status-name="statusName"
        :hold-label="holdLabel"
        :initial="detailItem"
        :seen="detailSeen"
        :columns="columns"
        :approvals="waitingOn(detailRef)"
        :is-admin="isAdmin"
        :people="people"
        :stale-days="stale[detailRef]"
        :done-status="doneStatus"
        :sourced="sourced"
        @answered="load"
        @updated="updated"
        @assigned="assignedInDetail"
        @retimed="load"
        @move="
          async (to, item) => {
            await undoable(item.ref, () => move(detailItem ?? item, to))
            for (const page of lists()) void page.load()
          }
        "
        @deleted="deleted"
        @archived="archived"
      />
    </template>
  </UApp>
</template>
