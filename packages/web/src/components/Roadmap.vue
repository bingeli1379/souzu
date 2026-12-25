<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { call, messageOf } from '../api'
import { columns as axis, overlaps, span, type Unit } from '../timeline'

// The board's roadmap (D206, D208): its epics in rows, grouped by category, each drawn as the
// phases it runs through on a week, month or quarter axis. Read only here; it is changed
// through the user MCP or the API.
interface Phase {
  id: string
  epic: string
  type: string
  start: string
  end: string
}
interface Roadmap {
  settings: {
    phaseTypes: { id: string; name: string; colour: string }[]
    tags: string[]
    counted: string
    holidays: { name: string; start: string; end: string }[]
    categories: { id: string; name: string }[]
  }
  epics: { ref: string; title: string; tag?: string; category?: string; phases: Phase[] }[]
}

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
onMounted(load)

// The unit is the reader's own, kept in this browser.
const UNIT_KEY = 'souzu.roadmapUnit'
const UNITS: { value: Unit; label: string }[] = [
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'quarter', label: 'Quarter' },
]
const unit = ref<Unit>(
  ((v) => (v === 'month' || v === 'quarter' ? v : 'week'))(
    globalThis.localStorage?.getItem(UNIT_KEY),
  ),
)
watch(unit, (u) => localStorage.setItem(UNIT_KEY, u))

// The reader's own day, not UTC's.
const today = (() => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
})()

// How wide the axis has to be to reach the right edge: the box less the 16rem name column.
const frame = ref<HTMLElement>()
const room = ref(0)
const sized = new ResizeObserver(([entry]) => {
  room.value = Math.max(0, (entry?.contentRect.width ?? 0) - 256)
})
watch(frame, (el, was) => {
  if (was) sized.unobserve(was)
  if (el) sized.observe(el)
})
onBeforeUnmount(() => sized.disconnect())

const planned = computed(() =>
  (map.value?.epics ?? []).flatMap((e) => e.phases.flatMap((p) => [p.start, p.end])),
)
const cols = computed(() => axis(today, planned.value, unit.value, room.value))
const width = computed(() => {
  const last = cols.value.at(-1)
  return last === undefined ? 0 : last.left + last.width
})
const todayCol = computed(() => cols.value.find((c) => c.start <= today && today <= c.end))
const holidays = computed(() =>
  (map.value?.settings.holidays ?? []).map((h) => ({
    ...h,
    ...span(cols.value, h.start, h.end),
  })),
)

// Written out whole so Tailwind sees every class.
const COLOURS: Record<string, string> = {
  cyan: 'bg-cyan-500 text-white',
  amber: 'bg-amber-400 text-amber-950',
  indigo: 'bg-indigo-500 text-white',
  emerald: 'bg-emerald-500 text-white',
  rose: 'bg-rose-500 text-white',
  violet: 'bg-violet-500 text-white',
  lime: 'bg-lime-400 text-lime-950',
  sky: 'bg-sky-500 text-white',
}
// Where a stretch of days is drawn on the axis.
const box = (start: string, end: string) => {
  const s = span(cols.value, start, end)
  return { left: `${s.left}px`, width: `${s.width}px` }
}
const typeOf = (id: string) => map.value?.settings.phaseTypes.find((t) => t.id === id)

const groups = computed(() => {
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
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col gap-4 pb-3">
    <div class="flex flex-wrap items-center gap-3 px-1">
      <h2 class="text-lg font-semibold">Roadmap</h2>
      <UFieldGroup class="ms-auto" aria-label="Time unit">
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
    </div>
    <UAlert v-if="error" color="error" variant="subtle" :title="error" />
    <p v-else-if="map === undefined" class="flex items-center gap-2 text-sm text-muted">
      <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />
      Loading the roadmap…
    </p>
    <p v-else-if="map.epics.length === 0" class="px-1 text-sm text-dimmed">
      No epics yet. Add one from a card's detail, or with the user MCP.
    </p>
    <UAlert
      v-if="map && map.epics.length > 0 && planned.length === 0"
      icon="i-lucide-sparkles"
      color="neutral"
      variant="subtle"
      title="Nothing is planned yet"
      description="Ask the assistant at the bottom right, for example “add a Dev phase to an epic from Jan 5 to Jan 23”, or use add_phase in the user MCP."
    />
    <!-- As tall as its rows, scrolling only once they outgrow the page. -->
    <section
      v-if="map && map.epics.length > 0"
      ref="frame"
      aria-label="Roadmap"
      class="scrollbar-always min-h-0 overflow-auto rounded-xl border border-default"
    >
      <div class="relative" :style="{ width: `calc(16rem + ${width}px)` }">
        <!-- Holidays and today run the whole height, under the rows. -->
        <div
          class="pointer-events-none absolute inset-y-0 left-64"
          :style="{ width: `${width}px` }"
        >
          <div
            v-if="todayCol"
            class="absolute inset-y-0 bg-primary/10"
            :style="{ left: `${todayCol.left}px`, width: `${todayCol.width}px` }"
          />
          <div
            v-for="h in holidays"
            :key="`${h.name}${h.start}`"
            class="holiday absolute inset-y-0"
            :style="{ left: `${h.left}px`, width: `${h.width}px` }"
          />
        </div>

        <div class="sticky top-0 z-20 flex border-b border-default bg-default">
          <div
            class="sticky left-0 z-10 w-64 shrink-0 border-e border-default bg-default px-3 py-2 text-xs font-medium text-muted"
          >
            Epic / Category
          </div>
          <div class="relative h-8 shrink-0" :style="{ width: `${width}px` }">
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
        </div>

        <div v-for="group in groups" :key="group.id" role="group" :aria-label="group.name">
          <div class="flex border-b border-default">
            <div
              class="sticky left-0 z-10 w-64 shrink-0 bg-elevated px-3 py-1.5 text-sm font-semibold"
            >
              {{ group.name }}
            </div>
            <div class="shrink-0 bg-elevated/60" :style="{ width: `${width}px` }" />
          </div>
          <div
            v-for="epic in group.epics"
            :key="epic.ref"
            role="row"
            :aria-label="epic.title"
            class="flex border-b border-default last:border-b-0"
          >
            <div
              class="sticky left-0 z-10 flex w-64 shrink-0 items-center gap-2 border-e border-default bg-default px-3 py-1.5"
            >
              <span class="min-w-0 flex-1 truncate text-sm" :title="`${epic.ref} ${epic.title}`">
                {{ epic.title }}
              </span>
              <UBadge
                v-if="epic.tag"
                :label="epic.tag"
                color="neutral"
                variant="subtle"
                size="sm"
              />
            </div>
            <div class="relative h-9 shrink-0" :style="{ width: `${width}px` }">
              <span
                v-for="p in epic.phases"
                :key="p.id"
                role="img"
                :aria-label="`${typeOf(p.type)?.name ?? p.type} ${dayLabel(p.start)} – ${dayLabel(p.end)}`"
                :title="`${typeOf(p.type)?.name ?? p.type}: ${dayLabel(p.start)} – ${dayLabel(p.end)}`"
                class="absolute top-1.5 bottom-1.5 flex items-center overflow-hidden rounded px-1.5 text-xs font-medium whitespace-nowrap"
                :class="COLOURS[typeOf(p.type)?.colour ?? ''] ?? 'bg-neutral-400 text-white'"
                :style="box(p.start, p.end)"
              >
                {{ typeOf(p.type)?.name ?? p.type }}
              </span>
            </div>
          </div>
        </div>

        <div
          v-if="counted"
          role="row"
          :aria-label="`${counted.name} at once`"
          class="sticky bottom-0 z-20 flex border-t border-default bg-default"
        >
          <div
            class="sticky left-0 z-10 w-64 shrink-0 border-e border-default bg-default px-3 py-1.5 text-xs font-medium text-muted"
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
  </div>
</template>

<style scoped>
.holiday {
  background: repeating-linear-gradient(
    -45deg,
    color-mix(in oklab, var(--ui-text-muted) 18%, transparent) 0 2px,
    transparent 2px 7px
  );
}
</style>
