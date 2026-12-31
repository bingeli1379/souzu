<script setup lang="ts">
import { mentions } from '@souzu/core'
import { computed, onMounted, ref, watch } from 'vue'
import { call, messageOf, sendJson, type Item } from '../api'
import type { Sprint } from '../sprint'
import { mayChange } from '../viewer'
import RowEpic from './RowEpic.vue'
import RowTitle from './RowTitle.vue'

// Done work to look back on (D203): the closed sprints, last first, each opened to its finished
// items; on a board without sprints, every item in done. Anything here can be archived, which
// takes it off every list until restored.
const emit = defineEmits<{ changed: []; open: [item: Item] }>()

type Completed = { sprints: (Sprint & { completedAt?: string })[] } | { items: Item[] }
interface Archived {
  item: Item
  at: string
}

const completed = ref<Completed>()
const archived = ref<Archived[]>([])
// The items of each closed sprint opened so far, by its id.
const finished = ref<Record<string, Item[]>>({})
const opened = ref<Set<string>>(new Set())
const showArchived = ref(false)
const error = ref('')
const toast = useToast()
const query = ref('')
const searching = computed(() => query.value.trim() !== '')
const matches = (item: Item): boolean => mentions(item, query.value)

async function load(): Promise<void> {
  try {
    const [done, kept] = await Promise.all([
      call<Completed>('/api/completed'),
      call<Archived[]>('/api/archived'),
    ])
    completed.value = done
    archived.value = kept
    // What is on the page is read again: a search shows the sprints nobody opened too.
    const ids =
      searching.value && 'sprints' in done ? done.sprints.map((s) => s.id) : [...opened.value]
    finished.value = Object.fromEntries(
      Object.entries(finished.value).filter(([id]) => ids.includes(id)),
    )
    await Promise.all(ids.map(read))
    error.value = ''
  } catch (e) {
    error.value = messageOf(e)
  }
}
onMounted(load)
// As the Backlog page's.
function follow(ref: string, item: Item | undefined): void {
  const swap = (items: Item[]): Item[] =>
    items.flatMap((i) => (i.ref !== ref ? [i] : item === undefined ? [] : [item]))
  finished.value = Object.fromEntries(Object.entries(finished.value).map(([k, v]) => [k, swap(v)]))
  if (completed.value !== undefined && 'items' in completed.value)
    completed.value = { items: swap(completed.value.items) }
}
defineExpose({ load, follow })

async function read(id: string): Promise<void> {
  // Read before the others are copied: several are read at once, and each keeps the rest.
  const items = await call<Item[]>(`/api/completed/${encodeURIComponent(id)}`)
  finished.value = { ...finished.value, [id]: items }
}
async function toggle(id: string): Promise<void> {
  const next = new Set(opened.value)
  if (next.has(id)) next.delete(id)
  else {
    next.add(id)
    if (finished.value[id] === undefined) await read(id).catch((e) => (error.value = messageOf(e)))
  }
  opened.value = next
}
// A search looks through every closed sprint, so each is read once it starts.
watch(searching, async (now) => {
  const done = completed.value
  if (!now || done === undefined || !('sprints' in done)) return
  await Promise.all(
    done.sprints.filter((s) => finished.value[s.id] === undefined).map((s) => read(s.id)),
  ).catch((e) => (error.value = messageOf(e)))
})

const sprintSections = computed(() => {
  const done = completed.value
  if (done === undefined || !('sprints' in done)) return []
  return done.sprints
    .map((s) => ({ sprint: s, items: (finished.value[s.id] ?? []).filter(matches) }))
    .filter((s) => !searching.value || s.items.length > 0)
})
const doneItems = computed(() => {
  const done = completed.value
  return done !== undefined && 'items' in done ? done.items.filter(matches) : []
})
const archivedShown = computed(() => archived.value.filter((a) => matches(a.item)))

async function archive(refs: string[]): Promise<void> {
  if (refs.length === 0) return
  try {
    const { stopped } = await call<{ stopped: string[] }>(
      '/api/archived',
      sendJson('POST', { refs }),
    )
    toast.add({
      title: `Archived ${refs.length === 1 ? refs[0] : `${refs.length} items`}`,
      ...(stopped.length > 0 ? { description: `Stopped the agent on ${stopped.join(', ')}` } : {}),
      color: 'success',
      actions: [{ label: 'Undo', onClick: () => void restore(refs) }],
    })
    await load()
    emit('changed')
  } catch (e) {
    toast.add({ title: messageOf(e), color: 'error' })
  }
}
async function restore(refs: string[]): Promise<void> {
  try {
    await call('/api/archived/restore', sendJson('POST', { refs }))
    await load()
    emit('changed')
  } catch (e) {
    toast.add({ title: messageOf(e), color: 'error' })
  }
}

const day = (iso?: string): string => (iso === undefined ? '' : new Date(iso).toLocaleDateString())
// The year is on the sprint's own dates beside it, unless it was completed in another one.
const completedDay = (iso: string, end?: string): string =>
  end !== undefined && new Date(iso).getFullYear() === new Date(end).getFullYear()
    ? new Date(iso).toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' })
    : day(iso)
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pb-3">
    <h2 class="px-1 text-lg font-semibold">History</h2>
    <UAlert v-if="error" color="error" variant="subtle" :title="error" />
    <p v-else-if="completed === undefined" class="flex items-center gap-2 text-sm text-muted">
      <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />
      Loading the history…
    </p>
    <template v-else>
      <UInput
        v-model="query"
        icon="i-lucide-search"
        placeholder="Search by title or ref"
        aria-label="Search the history"
        class="w-full sm:max-w-sm"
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

      <template v-if="'sprints' in completed">
        <p v-if="sprintSections.length === 0" class="px-1 text-sm text-dimmed">
          {{ searching ? 'Nothing done matches.' : 'No sprint is complete yet.' }}
        </p>
        <section
          v-for="{ sprint, items } in sprintSections"
          :key="sprint.id"
          :aria-label="sprint.name"
          class="flex flex-col gap-2 rounded-xl bg-(--lane) p-3"
        >
          <!-- The whole row opens it; the chevron's own click reaches here too, keys included. -->
          <header
            class="flex cursor-pointer flex-wrap items-center gap-2 select-none max-sm:gap-y-0"
            @click="toggle(sprint.id)"
          >
            <UButton
              :icon="
                opened.has(sprint.id) || searching
                  ? 'i-lucide-chevron-down'
                  : 'i-lucide-chevron-right'
              "
              :label="sprint.name"
              :aria-expanded="opened.has(sprint.id) || searching"
              color="neutral"
              variant="ghost"
              class="-ms-2 font-semibold"
            />
            <!-- On a phone always the line below the name, however long the dates are. -->
            <span
              class="flex flex-wrap gap-x-2 text-sm text-muted max-sm:order-1 max-sm:basis-full max-sm:ps-7 max-sm:text-xs"
            >
              <span>{{ day(sprint.startDate) }} – {{ day(sprint.endDate) }}</span>
              <span v-if="sprint.completedAt" class="text-dimmed">
                completed {{ completedDay(sprint.completedAt, sprint.endDate) }}
              </span>
            </span>
            <UButton
              v-if="mayChange && (opened.has(sprint.id) || searching) && items.length > 0"
              label="Archive all"
              icon="i-lucide-archive"
              color="neutral"
              variant="ghost"
              size="sm"
              class="ms-auto"
              @click.stop="archive(items.map((i) => i.ref))"
            />
          </header>
          <p v-if="sprint.goal && (opened.has(sprint.id) || searching)" class="text-sm text-muted">
            {{ sprint.goal }}
          </p>
          <ul v-if="opened.has(sprint.id) || searching" class="flex flex-col gap-1">
            <li
              v-for="item in items"
              :key="item.ref"
              class="relative flex items-center gap-2 rounded-lg bg-default px-3 py-2 text-sm max-sm:flex-wrap max-sm:gap-y-0.5"
            >
              <span class="font-mono text-xs whitespace-nowrap text-dimmed">{{ item.ref }}</span>
              <RowEpic v-if="item.epic" :epic="item.epic" />
              <RowTitle :title="item.title" @open="emit('open', item)" />
              <UButton
                v-if="mayChange"
                icon="i-lucide-archive"
                :aria-label="`Archive ${item.ref}`"
                color="neutral"
                variant="ghost"
                size="xs"
                class="relative z-10 max-sm:ms-auto"
                @click="archive([item.ref])"
              />
            </li>
            <li v-if="items.length === 0" class="px-3 py-2 text-sm text-dimmed">
              {{ finished[sprint.id] === undefined ? 'Loading…' : 'Nothing left to show.' }}
            </li>
          </ul>
        </section>
      </template>

      <section v-else aria-label="Done" class="flex flex-col gap-2 rounded-xl bg-(--lane) p-3">
        <header class="flex items-center gap-2">
          <h3 class="font-semibold">Done</h3>
          <span class="text-sm text-dimmed">{{ doneItems.length }} items</span>
          <UButton
            v-if="mayChange && doneItems.length > 0"
            label="Archive all"
            icon="i-lucide-archive"
            color="neutral"
            variant="ghost"
            size="sm"
            class="ms-auto"
            @click="archive(doneItems.map((i) => i.ref))"
          />
        </header>
        <ul class="flex flex-col gap-1">
          <li
            v-for="item in doneItems"
            :key="item.ref"
            class="relative flex items-center gap-2 rounded-lg bg-default px-3 py-2 text-sm max-sm:flex-wrap max-sm:gap-y-0.5"
          >
            <span class="font-mono text-xs whitespace-nowrap text-dimmed">{{ item.ref }}</span>
            <RowEpic v-if="item.epic" :epic="item.epic" />
            <RowTitle :title="item.title" @open="emit('open', item)" />
            <UButton
              v-if="mayChange"
              icon="i-lucide-archive"
              :aria-label="`Archive ${item.ref}`"
              color="neutral"
              variant="ghost"
              size="xs"
              class="relative z-10 max-sm:ms-auto"
              @click="archive([item.ref])"
            />
          </li>
          <li v-if="doneItems.length === 0" class="px-3 py-2 text-sm text-dimmed">
            {{ searching ? 'Nothing done matches.' : 'Nothing is done yet.' }}
          </li>
        </ul>
      </section>

      <section
        aria-label="Archived"
        class="flex flex-col gap-2 rounded-xl border border-dashed border-default p-3"
      >
        <header
          class="flex cursor-pointer items-center gap-2 select-none"
          @click="showArchived = !showArchived"
        >
          <UButton
            :icon="showArchived || searching ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
            label="Archived"
            :aria-expanded="showArchived || searching"
            color="neutral"
            variant="ghost"
            class="-ms-2 font-semibold"
          />
          <span class="text-sm text-dimmed">
            {{ searching ? `${archivedShown.length} of ${archived.length}` : archived.length }}
            items
          </span>
        </header>
        <ul v-if="showArchived || searching" class="flex flex-col gap-1">
          <li
            v-for="{ item, at } in archivedShown"
            :key="item.ref"
            class="flex items-center gap-2 rounded-lg bg-default/60 px-3 py-2 text-sm text-muted max-sm:flex-wrap max-sm:gap-y-0.5"
          >
            <span class="font-mono text-xs whitespace-nowrap text-dimmed">{{ item.ref }}</span>
            <RowEpic v-if="item.epic" :epic="item.epic" />
            <span class="order-1 basis-full sm:hidden" aria-hidden="true" />
            <span class="min-w-0 flex-1 truncate max-sm:order-2">{{ item.title }}</span>
            <span class="hidden text-xs text-dimmed sm:inline">archived {{ day(at) }}</span>
            <UButton
              v-if="mayChange"
              label="Restore"
              icon="i-lucide-archive-restore"
              color="neutral"
              variant="ghost"
              size="xs"
              class="max-sm:ms-auto"
              @click="restore([item.ref])"
            />
          </li>
          <li v-if="archivedShown.length === 0" class="px-3 py-2 text-sm text-dimmed">
            {{ searching ? 'Nothing archived matches.' : 'Nothing is archived.' }}
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>
