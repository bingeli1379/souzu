<script setup lang="ts">
import type { Statistics } from '@souzu/core'
import { computed, onMounted, ref } from 'vue'
import { call, messageOf, type Item } from '../api'
import { weekRows } from '../statistics-export'
import ExportMenu, { type Sheet } from './ExportMenu.vue'
import SprintStatistics from './SprintStatistics.vue'
import StuckCards from './StuckCards.vue'

// How the board is doing (D231): what is stuck, how fast cards go through, and how often an
// agent gets one through in a single run; by the sprint on a board that runs them (D235). The whole board's, never one person's.
const props = defineProps<{
  // The board's stations by id, to show their names.
  names: Record<string, string>
  colour: (status: string) => string
}>()
const emit = defineEmits<{ open: [ref: string] }>()

const stats = ref<Statistics>()
const error = ref('')
onMounted(async () => {
  try {
    stats.value = await call<Statistics>('/api/statistics')
  } catch (e) {
    error.value = messageOf(e)
  }
})

const nameOf = (status: string): string => props.names[status] ?? status
const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`
// A whole number of days, or one decimal; under a tenth of one it is not nothing.
const daysText = (days: number): string =>
  days > 0 && days < 0.05 ? '<0.1' : String(Math.round(days * 10) / 10)
const dayName = (day: string): string =>
  new Date(`${day}T00:00:00`).toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' })

const thisWeek = computed(() => stats.value?.weeks.at(-1)?.refs.length ?? 0)
const lastWeek = computed(() => stats.value?.weeks.at(-2)?.refs.length ?? 0)
const tiles = computed(() => {
  const s = stats.value
  if (s === undefined) return []
  return [
    { label: 'Done this week', value: String(thisWeek.value), note: `${lastWeek.value} last week` },
    {
      label: 'Typical time to done',
      value: s.toDone.days === undefined ? '–' : `${daysText(s.toDone.days)} d`,
      note:
        s.toDone.days === undefined
          ? 'nothing finished yet'
          : `working days, ${plural(s.toDone.items, 'card')}`,
    },
  ]
})

const most = computed(() => Math.max(1, ...(stats.value?.weeks.map((w) => w.refs.length) ?? [])))
const stays = computed(() => stats.value?.stays.filter((s) => s.days !== undefined) ?? [])
const slowest = computed(() => Math.max(0, ...stays.value.map((s) => s.days ?? 0)))
const percent = (part: number, whole: number): number =>
  whole === 0 ? 0 : Math.round((part / whole) * 100)
// Weeks, or sprints, from before the times were kept look emptier than they were.
const partial = computed(() => {
  const s = stats.value
  if (s === undefined) return ''
  if (s.since === undefined) return 'Nothing has moved yet.'
  const week = s.weeks[0]?.week
  const first =
    s.sprints === undefined
      ? week === undefined
        ? undefined
        : `${week}T00:00:00`
      : s.sprints[0]?.startDate
  return first !== undefined && new Date(s.since) > new Date(first)
    ? `Recording since ${new Date(s.since).toLocaleDateString()}. Earlier work may be missing.`
    : ''
})

const today = new Date().toLocaleDateString('sv')
const bySprint = ref<{ sheets: Sheet[] }>()
const sheets = computed<Sheet[]>(() => {
  const s = stats.value
  if (s === undefined) return []
  return s.sprints === undefined
    ? [{ file: 'weeks', rows: weekRows(s.weeks) }]
    : (bySprint.value?.sheets ?? [])
})

const week = ref<string>()
const finished = ref<Item[]>()
async function showWeek(day: string): Promise<void> {
  if (week.value === day) {
    week.value = undefined
    return
  }
  week.value = day
  finished.value = undefined
  try {
    const items = await call<Item[]>(`/api/statistics/done/${day}`)
    // Another week was picked while this one was read.
    if (week.value === day) finished.value = items
  } catch (e) {
    error.value = messageOf(e)
    week.value = undefined
  }
}
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pb-20">
    <div class="flex items-center justify-between gap-2 px-1">
      <h2 class="text-lg font-semibold">Statistics</h2>
      <ExportMenu v-if="sheets.length > 0" :sheets="sheets" :today="today" />
    </div>
    <UAlert v-if="error" color="error" variant="subtle" :title="error" />
    <p v-if="stats === undefined && !error" class="flex items-center gap-2 text-sm text-muted">
      <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />
      Counting…
    </p>
    <template v-if="stats !== undefined">
      <p v-if="partial" class="flex items-center gap-2 px-1 text-sm text-muted">
        <UIcon name="i-lucide-info" class="size-4 shrink-0" />
        {{ partial }}
      </p>

      <template v-if="stats.sprints !== undefined">
        <p v-if="stats.sprints.length === 0" class="px-1 text-sm text-dimmed">
          Start a sprint to see how it goes.
        </p>
        <SprintStatistics
          v-else
          ref="bySprint"
          :sprints="stats.sprints"
          :names="props.names"
          :colour="props.colour"
          @open="(ref) => emit('open', ref)"
        />
      </template>

      <dl v-if="stats.sprints === undefined" class="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div
          v-for="tile in tiles"
          :key="tile.label"
          class="flex flex-col gap-1 rounded-xl border border-default bg-default p-4"
        >
          <dt class="text-sm text-muted">{{ tile.label }}</dt>
          <dd class="text-3xl font-semibold text-highlighted">{{ tile.value }}</dd>
          <dd class="text-sm text-muted">{{ tile.note }}</dd>
        </div>
      </dl>

      <section
        v-if="stats.sprints === undefined"
        aria-labelledby="stuck-heading"
        class="flex flex-col gap-2 rounded-xl border border-default bg-default p-4"
      >
        <h3 id="stuck-heading" class="font-semibold">Stuck the longest</h3>
        <p v-if="stats.stuck.length === 0" class="text-sm text-dimmed">Nothing is stuck.</p>
        <StuckCards
          v-else
          :cards="stats.stuck"
          :names="props.names"
          :colour="props.colour"
          @open="(ref) => emit('open', ref)"
        />
      </section>

      <div class="grid gap-4 lg:grid-cols-2">
        <section
          v-if="stats.sprints === undefined"
          aria-labelledby="weeks-heading"
          class="flex min-w-0 flex-col gap-2 rounded-xl border border-default bg-default p-4"
        >
          <h3 id="weeks-heading" class="font-semibold">Done per week</h3>
          <p class="text-sm text-muted">Weeks start on Monday. Click one to see its cards.</p>
          <ul class="grid grid-cols-8 border-b border-default">
            <li v-for="(w, i) in stats.weeks" :key="w.week">
              <!-- A bar of the chart, not a button to look at: the whole slot is what is clicked. -->
              <button
                type="button"
                :aria-label="`Week of ${dayName(w.week)}: ${w.refs.length} done`"
                :aria-pressed="week === w.week"
                :disabled="w.refs.length === 0"
                class="flex h-40 w-full flex-col items-center justify-end gap-1 rounded-t-md enabled:hover:bg-elevated aria-pressed:bg-elevated"
                @click="showWeek(w.week)"
              >
                <span class="text-xs text-muted tabular-nums">{{ w.refs.length }}</span>
                <span
                  :class="[
                    'w-6 rounded-t',
                    i === stats.weeks.length - 1 ? 'bg-primary' : 'bg-primary/40',
                  ]"
                  :style="{ height: `${(w.refs.length / most) * 80}%` }"
                />
              </button>
            </li>
          </ul>
          <div class="grid grid-cols-8 text-center text-xs text-muted" aria-hidden="true">
            <span v-for="w in stats.weeks" :key="w.week">{{ dayName(w.week) }}</span>
          </div>
          <ul
            v-if="week !== undefined"
            :aria-label="`Done in the week of ${dayName(week)}`"
            class="flex flex-col"
          >
            <li v-if="finished === undefined" class="px-2 py-1.5 text-sm text-dimmed">Loading…</li>
            <li v-for="item in finished" :key="item.ref">
              <UButton
                color="neutral"
                variant="ghost"
                block
                class="justify-start gap-3 text-start font-normal"
                @click="emit('open', item.ref)"
              >
                <span class="shrink-0 font-mono text-xs text-dimmed">{{ item.ref }}</span>
                <span class="min-w-0 flex-1 truncate">{{ item.title }}</span>
              </UButton>
            </li>
          </ul>
        </section>

        <section
          aria-labelledby="stays-heading"
          class="flex min-w-0 flex-col gap-2 rounded-xl border border-default bg-default p-4"
        >
          <h3 id="stays-heading" class="font-semibold">Time in each status</h3>
          <p class="text-sm text-muted">Typical working days. The slowest is darker.</p>
          <!-- A week's board has it as a tile of its own above. -->
          <p
            v-if="stats.sprints !== undefined && stats.toDone.days !== undefined"
            class="flex flex-wrap items-baseline gap-x-2 border-b border-default pb-3"
          >
            <span class="text-3xl font-semibold text-highlighted"
              >{{ daysText(stats.toDone.days) }} d</span
            >
            <span class="text-sm text-muted"
              >from start to done, {{ plural(stats.toDone.items, 'card') }}</span
            >
          </p>
          <p v-if="stays.length === 0" class="text-sm text-dimmed">Nothing has moved yet.</p>
          <ul v-else class="flex flex-col gap-3 pt-1">
            <li v-for="s in stays" :key="s.status">
              <UTooltip :text="`Over ${plural(s.stays, 'stay')}`" :delay-duration="100">
                <div class="grid grid-cols-[7.5rem_1fr_3rem] items-center gap-3 text-sm">
                  <span class="truncate" :class="s.days === slowest ? 'font-semibold' : ''">
                    {{ nameOf(s.status) }}
                  </span>
                  <span
                    :class="[
                      'h-3.5 min-w-0.5 rounded-e',
                      s.days === slowest ? 'bg-primary' : 'bg-primary/40',
                    ]"
                    :style="{ width: `${slowest === 0 ? 0 : ((s.days ?? 0) / slowest) * 100}%` }"
                  />
                  <span class="text-end font-medium tabular-nums"
                    >{{ daysText(s.days ?? 0) }} d</span
                  >
                </div>
              </UTooltip>
            </li>
          </ul>
        </section>
        <section
          aria-labelledby="agents-heading"
          :class="[
            'flex min-w-0 flex-col gap-2 rounded-xl border border-default bg-default p-4',
            stats.sprints === undefined ? 'lg:col-span-2' : '',
          ]"
        >
          <h3 id="agents-heading" class="font-semibold">Done on the first try</h3>
          <p class="text-sm text-muted">Cards an agent finished in one run, by rule.</p>
          <p v-if="stats.rules.length === 0" class="text-sm text-dimmed">
            No agent has finished a run in
            {{ stats.sprints === undefined ? 'the last 8 weeks' : 'these sprints' }}.
          </p>
          <ul v-else class="flex flex-col gap-3 pt-1">
            <li
              v-for="r in stats.rules"
              :key="r.rule"
              class="grid grid-cols-[7.5rem_1fr_3rem] items-center gap-3 text-sm sm:grid-cols-[7.5rem_1fr_3rem_7rem]"
            >
              <span class="truncate">{{ r.rule }}</span>
              <UProgress
                :model-value="percent(r.firstTime, r.cards)"
                :aria-label="`${r.rule}: ${r.firstTime} of ${plural(r.cards, 'card')} in one run`"
                :ui="{
                  base: 'h-3.5 rounded-s-none rounded-e',
                  indicator: 'rounded-s-none rounded-e',
                }"
              />
              <span class="text-end font-medium tabular-nums">
                {{ percent(r.firstTime, r.cards) }}%
              </span>
              <span class="hidden text-end text-muted tabular-nums sm:inline">
                {{ r.firstTime }} of {{ plural(r.cards, 'card') }}
              </span>
            </li>
          </ul>
        </section>
      </div>
    </template>
  </div>
</template>
