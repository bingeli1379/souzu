<script setup lang="ts">
import { mentions } from '@souzu/core'
import { computed, onMounted, ref, watch } from 'vue'
import { call, messageOf, sendJson, type Item } from '../api'
import { dayOf, sprintDates, type Sprint } from '../sprint'
import EstimatePicker from './EstimatePicker.vue'
import CompleteSprintButton from './CompleteSprintButton.vue'
import RowEpic from './RowEpic.vue'
import RowTitle from './RowTitle.vue'
import SprintDates from './SprintDates.vue'
import StartSprint from './StartSprint.vue'
import { estimates } from '../estimates'
import { mayChange } from '../viewer'

// The sprints not closed and the backlog (D201): plan what the next sprint holds, start one,
// and send items between them. The board shows only the sprint under way; a local board
// without sprints shows its board here as one group, against the backlog.
const props = defineProps<{
  // Whoever may make, change and start sprints: an admin or a maintainer.
  plans: boolean
  // A station's display name by its id.
  names: Record<string, string>
  colour: (status: string) => string
  // The board is about to ask where the unfinished items go.
  asking: boolean
}>()
const emit = defineEmits<{
  changed: []
  // Complete the sprint under way, which the board asks about first.
  complete: [sprint: Sprint]
  open: [item: Item]
}>()

interface Group {
  sprint?: string
  items: Item[]
}

const sprints = ref<Sprint[]>([])
const groups = ref<Group[]>([])
const loaded = ref(false)
const error = ref('')
const toast = useToast()
const running = computed(() => sprints.value.find((s) => s.state === 'active'))
// A local board without sprints: a backlog alone.
const backlogOnly = computed(() => sprints.value.some((s) => s.board === true))
// What a new sprint is called unless renamed: the next number.
const nextName = ref('')
const labelOf = (s: Sprint): string => (s.board === true ? 'Board' : s.name)
const itemsOf = (sprint: string | undefined): Item[] =>
  groups.value.find((g) => g.sprint === sprint)?.items ?? []
const backlog = computed(() => groups.value.find((g) => g.sprint === undefined)?.items ?? [])

async function load(): Promise<void> {
  try {
    const plan = await call<{
      sprints: Sprint[]
      groups: Group[]
      nextName?: string
    }>('/api/sprints')
    nextName.value = plan.nextName ?? ''
    sprints.value = plan.sprints
    groups.value = plan.groups
    loaded.value = true
    error.value = ''
  } catch (e) {
    error.value = messageOf(e)
  }
}
onMounted(load)
// The item was changed or, left out, deleted in its detail. Shown from what the change returned
// rather than read again: a tracker's search can lag behind it (D54).
function follow(ref: string, item: Item | undefined): void {
  for (const group of groups.value)
    group.items = group.items.flatMap((i) =>
      i.ref !== ref ? [i] : item === undefined ? [] : [item],
    )
}
defineExpose({ load, follow })

// What else an item can go to from where it is.
const placesFor = (ref: string, from: string | undefined) => [
  ...sprints.value
    .filter((s) => s.id !== from)
    .map((s) => ({ label: labelOf(s), onSelect: () => void move([ref], s.id) })),
  ...(from === undefined
    ? []
    : [{ label: 'Backlog', onSelect: () => void move([ref], undefined) }]),
  { type: 'separator' as const },
  { label: 'Archive', icon: 'i-lucide-archive', onSelect: () => void archive(ref) },
]

// Off every list until restored from History (D203).
async function archive(ref: string): Promise<void> {
  try {
    await call('/api/archived', sendJson('POST', { refs: [ref] }))
    toast.add({
      title: `Archived ${ref}`,
      color: 'success',
      actions: [
        {
          label: 'Undo',
          onClick: () => void restore(ref),
        },
      ],
    })
    await load()
    emit('changed')
  } catch (e) {
    toast.add({ title: messageOf(e), color: 'error' })
  }
}

async function restore(ref: string): Promise<void> {
  try {
    await call('/api/archived/restore', sendJson('POST', { refs: [ref] }))
    await load()
    emit('changed')
  } catch (e) {
    toast.add({ title: messageOf(e), color: 'error' })
  }
}

// rank: where among the items it lands, just before or after another one (D115).
async function move(
  refs: string[],
  sprint: string | undefined,
  rank?: { before: string } | { after: string },
): Promise<void> {
  try {
    const [first] = refs
    if (rank === undefined || refs.length !== 1 || first === undefined) {
      const { stopped } = await call<{ stopped: string[] }>(
        '/api/sprints/move',
        sendJson('POST', { refs, sprint: sprint ?? null }),
      )
      if (stopped.length > 0)
        toast.add({
          title: `Stopped the agent on ${stopped.join(', ')}`,
          description: 'It left the board.',
          color: 'warning',
        })
    }
    if (rank !== undefined && first !== undefined)
      await call(`/api/items/${encodeURIComponent(first)}/rank`, sendJson('POST', rank))
    await load()
    emit('changed')
  } catch (e) {
    toast.add({ title: messageOf(e), color: 'error' })
  }
}

// Dragging an item into another sprint, or into the backlog.
const dragged = ref<{ ref: string; from: string | undefined }>()
const over = ref<string | null>(null)
// The row under the dragged item, and which half of it: up or down the order.
const overRow = ref<{ ref: string; place: 'before' | 'after' }>()
// The row itself is what moves: a text selection running across rows would be dragged instead.
function startDrag(event: DragEvent, ref: string, from: string | undefined): void {
  window.getSelection()?.removeAllRanges()
  const row = event.currentTarget as HTMLElement
  if (event.dataTransfer !== null) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', ref)
    const box = row.getBoundingClientRect()
    event.dataTransfer.setDragImage(row, event.clientX - box.left, event.clientY - box.top)
  }
  dragged.value = { ref, from }
}
function rowOver(event: DragEvent, ref: string): void {
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
  overRow.value = { ref, place: event.clientY < box.top + box.height / 2 ? 'before' : 'after' }
}
function drop(sprint: string | undefined): void {
  const d = dragged.value
  const row = overRow.value
  dragged.value = undefined
  over.value = null
  overRow.value = undefined
  if (d === undefined) return
  // Onto another item: there in the order, moved into its section first when it came from
  // another one. Onto the section itself: its bottom.
  if (row !== undefined && row.ref !== d.ref) {
    if (d.from !== sprint) void moveThenRank(d.ref, sprint, row)
    else void move([d.ref], sprint, { [row.place]: row.ref } as { before: string })
    return
  }
  if (d.from !== sprint) void move([d.ref], sprint)
}
async function moveThenRank(
  ref: string,
  sprint: string | undefined,
  row: { ref: string; place: 'before' | 'after' },
): Promise<void> {
  await move([ref], sprint)
  await move([ref], sprint, { [row.place]: row.ref } as { before: string })
}

// A sprint's name, goal and dates; a new one when editing has no id.
const editing = ref<{ id?: string; name: string; goal: string; start: string; end: string }>()
const editOpen = computed({
  get: () => editing.value !== undefined,
  set: (v) => {
    if (!v) editing.value = undefined
  },
})
const saving = ref(false)
const editingDays = computed({
  get: () => ({ start: editing.value?.start ?? '', end: editing.value?.end ?? '' }),
  set: (days: { start: string; end: string }) => {
    if (editing.value === undefined) return
    editing.value.start = days.start
    editing.value.end = days.end
  },
})
// A new sprint is offered the days after the last one planned, as long as the board's weeks,
// so the next few can be laid out ahead; clearing them leaves it to the start.
async function edit(sprint?: Sprint): Promise<void> {
  if (sprint !== undefined) {
    editing.value = {
      id: sprint.id,
      name: sprint.name,
      goal: sprint.goal,
      start: dayOf(sprint.startDate),
      end: dayOf(sprint.endDate),
    }
    return
  }
  const ends = sprints.value.flatMap((s) =>
    s.board === true || s.endDate === undefined ? [] : [dayOf(s.endDate)],
  )
  const last = ends.sort().at(-1)
  const today = dayOf(new Date().toISOString())
  try {
    const days = await call<{ start: string; end: string }>(
      last === undefined || last < today
        ? `/api/sprints/days?from=${today}`
        : `/api/sprints/days?after=${last}`,
    )
    editing.value = { name: nextName.value, goal: '', ...days }
  } catch (e) {
    toast.add({ title: messageOf(e), color: 'error' })
  }
}
async function saveSprint(): Promise<void> {
  const e = editing.value
  if (e === undefined) return
  saving.value = true
  try {
    const body = {
      name: e.name,
      goal: e.goal,
      ...sprintDates(e.start, e.end),
    }
    if (e.id === undefined) await call('/api/sprints', sendJson('POST', body))
    else await call(`/api/sprints/${encodeURIComponent(e.id)}`, sendJson('PATCH', body))
    editing.value = undefined
    await load()
  } catch (err) {
    toast.add({ title: messageOf(err), color: 'error' })
  } finally {
    saving.value = false
  }
}

const starting = ref<Sprint>()
const startOpen = computed({
  get: () => starting.value !== undefined,
  set: (v) => {
    if (!v) starting.value = undefined
  },
})
async function started(): Promise<void> {
  await load()
  emit('changed')
}

// A new item straight into the backlog.
const title = ref('')
async function add(): Promise<void> {
  if (title.value.trim() === '') return
  try {
    await call('/api/items', sendJson('POST', { title: title.value, body: '', backlog: true }))
    title.value = ''
    await load()
  } catch (e) {
    toast.add({ title: messageOf(e), color: 'error' })
  }
}

const span = (s: Sprint): string =>
  s.startDate === undefined || s.endDate === undefined
    ? 'No dates yet'
    : `${new Date(s.startDate).toLocaleDateString()} – ${new Date(s.endDate).toLocaleDateString()}`
// What the search keeps: items whose ref or title holds every word typed, in any case.
const query = ref('')
const matches = (item: Item): boolean => mentions(item, query.value)
const sections = computed(() =>
  [
    ...sprints.value.map((s) => ({
      key: s.id,
      sprint: s as Sprint | undefined,
      all: itemsOf(s.id),
    })),
    { key: '', sprint: undefined, all: backlog.value },
  ].map((s) => ({ ...s, items: s.all.filter(matches) })),
)
// The points of a section, once anything in it is estimated: what a sprint is planned by (D236).
const pointsOf = (items: readonly Item[]): string => {
  if (estimates.value.length === 0 || items.every((i) => i.estimate === undefined)) return ''
  const sum = Math.round(items.reduce((n, i) => n + (i.estimate ?? 0), 0) * 100) / 100
  return `, ${sum} ${sum === 1 ? 'point' : 'points'}`
}
// The board shows the item too, so it hears of the change.
function estimated(item: Item): void {
  follow(item.ref, item)
  emit('changed')
}
const searching = computed(() => query.value.trim() !== '')
</script>

<template>
  <!-- A page of its own beside the board: the backlog holds more than a dialog shows. -->
  <div class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pb-3">
    <div class="flex flex-wrap items-center gap-3 px-1">
      <h2 class="text-lg font-semibold">Backlog</h2>
      <UButton
        v-if="plans && loaded && !backlogOnly"
        label="New sprint"
        icon="i-lucide-plus"
        class="ms-auto"
        @click="edit()"
      />
    </div>
    <UAlert v-if="error" color="error" variant="subtle" :title="error" />
    <p v-else-if="!loaded" class="flex items-center gap-2 text-sm text-muted">
      <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />
      Loading the backlog…
    </p>
    <div v-else class="flex flex-col gap-5">
      <UInput
        v-model="query"
        icon="i-lucide-search"
        placeholder="Search by title or ref"
        aria-label="Search the backlog"
        class="w-full sm:max-w-sm"
        :ui="{ trailing: 'pe-1' }"
      >
        <template v-if="searching" #trailing>
          <UButton
            icon="i-lucide-x"
            aria-label="Clear the search"
            color="neutral"
            variant="link"
            size="sm"
            @click="query = ''"
          />
        </template>
      </UInput>
      <section
        v-for="section in sections"
        :key="section.key"
        :aria-label="section.sprint ? labelOf(section.sprint) : 'Backlog'"
        class="flex flex-col gap-2 rounded-xl p-3 transition-colors"
        :class="
          over === section.key ? 'bg-primary/10 ring-2 ring-primary ring-inset' : 'bg-(--lane)'
        "
        @dragenter.prevent="over = section.key"
        @dragover.prevent
        @drop.prevent="drop(section.sprint?.id)"
      >
        <header class="flex flex-wrap items-center gap-x-2 gap-y-1">
          <!-- One line on a phone, whatever is in it: a long name breaks inside its own room. -->
          <div class="flex min-w-0 basis-full items-center gap-2 sm:contents">
            <h3 class="min-w-0 font-semibold">
              {{ section.sprint ? labelOf(section.sprint) : 'Backlog' }}
            </h3>
            <UBadge
              v-if="section.sprint?.state === 'active' && !section.sprint.board"
              label="Under way"
              color="success"
              variant="subtle"
              size="sm"
              class="shrink-0"
            />
            <span
              v-if="section.sprint && !section.sprint.board && plans"
              class="ms-auto flex shrink-0 gap-1 sm:order-2"
            >
              <UButton
                label="Edit"
                color="neutral"
                variant="ghost"
                size="sm"
                @click="edit(section.sprint)"
              />
              <CompleteSprintButton
                v-if="section.sprint.state === 'active'"
                :loading="props.asking"
                @click="emit('complete', section.sprint)"
              />
              <UButton
                v-if="section.sprint.state === 'future'"
                label="Start"
                size="sm"
                :disabled="running !== undefined"
                @click="starting = section.sprint"
              />
            </span>
          </div>
          <span class="flex flex-wrap gap-x-2 text-sm text-dimmed max-sm:text-xs sm:order-1">
            <span v-if="section.sprint && !section.sprint.board" class="text-muted">{{
              span(section.sprint)
            }}</span>
            <span>
              {{
                searching
                  ? `${section.items.length} of ${section.all.length}`
                  : section.items.length
              }}
              {{ section.all.length === 1 ? 'item' : 'items' }}{{ pointsOf(section.items) }}
            </span>
          </span>
        </header>
        <p v-if="section.sprint?.goal" class="text-sm text-muted">{{ section.sprint.goal }}</p>
        <ul class="flex flex-col gap-1">
          <li
            v-for="item in section.items"
            :key="item.ref"
            :draggable="mayChange"
            class="relative flex cursor-grab items-center gap-2 max-sm:flex-wrap max-sm:gap-y-0.5 rounded-lg bg-default px-3 py-2 text-sm select-none active:cursor-grabbing"
            @dragstart="startDrag($event, item.ref, section.sprint?.id)"
            @dragover.prevent="rowOver($event, item.ref)"
            @dragend="
              () => {
                dragged = undefined
                overRow = undefined
                over = null
              }
            "
          >
            <!-- Where it lands, in the middle of the gap: below one row is above the next. -->
            <span
              v-if="overRow?.ref === item.ref && dragged?.ref !== item.ref"
              aria-hidden="true"
              class="pointer-events-none absolute inset-x-1 h-0.5 rounded-full bg-primary"
              :class="overRow.place === 'before' ? '-top-[3px]' : '-bottom-[3px]'"
            />
            <span class="font-mono text-xs whitespace-nowrap text-dimmed">{{ item.ref }}</span>
            <RowEpic v-if="item.epic" :epic="item.epic" />
            <RowTitle :title="item.title" @open="emit('open', item)" />
            <UBadge
              :label="props.names[item.status] ?? item.status"
              color="neutral"
              variant="soft"
              size="sm"
              class="shrink-0 max-sm:order-3"
              :class="props.colour(item.status)"
            />
            <span class="flex shrink-0 items-center gap-2 max-sm:ms-auto">
              <EstimatePicker v-if="estimates.length > 0" :item="item" @updated="estimated">
                <!-- The same circle, still empty. -->
                <span class="size-5 rounded-full border border-dashed border-accented" />
              </EstimatePicker>
              <UDropdownMenu
                v-if="mayChange"
                :items="placesFor(item.ref, section.sprint?.id)"
                :content="{ align: 'end' }"
              >
                <UButton
                  icon="i-lucide-arrow-right-left"
                  :aria-label="`Move ${item.ref}`"
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  class="relative z-10"
                />
              </UDropdownMenu>
            </span>
          </li>
          <li v-if="section.items.length === 0" class="px-3 py-2 text-sm text-dimmed">
            {{
              searching
                ? 'Nothing here matches.'
                : section.sprint
                  ? 'Drag items here to plan them.'
                  : 'Nothing waits here.'
            }}
          </li>
        </ul>
        <!-- A dashed outline with a plus: plain enough not to pass for one more item, and still
             plainly a place to add one. -->
        <form
          v-if="mayChange && !section.sprint"
          class="flex items-center gap-2 rounded-lg border border-dashed border-primary/40 px-1 py-0.5 transition-colors focus-within:border-primary hover:border-primary/70"
          @submit.prevent="add"
        >
          <UInput
            v-model="title"
            icon="i-lucide-plus"
            variant="none"
            placeholder="Add an item to the backlog"
            aria-label="Title of the new item"
            class="flex-1"
            :ui="{ leadingIcon: 'text-primary', base: 'placeholder:text-primary/80' }"
          />
          <UButton v-if="title.trim() !== ''" type="submit" label="Add" size="sm" />
        </form>
      </section>
    </div>
  </div>
  <UModal
    v-model:open="editOpen"
    :title="editing?.id === undefined ? 'New sprint' : 'Edit sprint'"
    :dismissible="false"
  >
    <template #body>
      <form v-if="editing" class="flex flex-col gap-4" @submit.prevent="saveSprint">
        <UFormField label="Name">
          <UInput v-model="editing.name" class="w-full" />
        </UFormField>
        <UFormField label="Goal">
          <UInput v-model="editing.goal" class="w-full" />
        </UFormField>
        <UFormField label="Days">
          <SprintDates v-model="editingDays" clearable />
        </UFormField>
      </form>
    </template>
    <template #footer>
      <span class="ms-auto flex gap-2">
        <UButton label="Cancel" color="neutral" variant="ghost" @click="editOpen = false" />
        <UButton label="Save" :loading="saving" @click="saveSprint" />
      </span>
    </template>
  </UModal>
  <StartSprint
    v-if="starting"
    :key="starting.id"
    v-model:open="startOpen"
    :sprint="starting"
    @started="started"
  />
</template>
