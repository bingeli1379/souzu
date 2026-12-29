<script setup lang="ts">
import type { Amount, SprintCard, SprintDetail, SprintSummary } from '@souzu/core'
import { computed, ref, watch } from 'vue'
import { call, messageOf } from '../api'
import { estimates } from '../estimates'
import { sprintCardRows, sprintRows } from '../statistics-export'
import EstimateBadge from './EstimateBadge.vue'
import type { Sheet } from './ExportMenu.vue'
import StuckCards from './StuckCards.vue'

// One sprint, card by card, above how the last ones went (D235).
const props = defineProps<{
  // Oldest first, the one under way last.
  sprints: SprintSummary[]
  names: Record<string, string>
  colour: (status: string) => string
}>()
const emit = defineEmits<{ open: [ref: string] }>()

const picked = ref(props.sprints.at(-1)?.id ?? '')
const detail = ref<SprintDetail>()
const error = ref('')
watch(
  picked,
  async (id) => {
    if (id === '') return
    error.value = ''
    try {
      const read = await call<SprintDetail>(`/api/statistics/sprints/${encodeURIComponent(id)}`)
      // Another one was picked while this one was read.
      if (picked.value === id) detail.value = read
    } catch (e) {
      if (picked.value === id) error.value = messageOf(e)
    }
  },
  { immediate: true },
)
const choices = computed(() =>
  props.sprints
    .map((s) => ({
      label: s.state === 'active' ? `${s.name} (under way)` : s.name,
      value: s.id,
    }))
    .reverse(),
)
const sprint = computed(() => props.sprints.find((s) => s.id === picked.value))
const running = computed(() => sprint.value?.state === 'active')

// Points only once some card has any: a board that never estimates reads in cards alone.
const pointed = computed(
  () =>
    estimates.value.length > 0 && props.sprints.some((s) => s.planned.points + s.added.points > 0),
)
const pointsText = (n: number): string => `${n} ${n === 1 ? 'point' : 'points'}`
const noteOf = (amount: Amount, words: string): string =>
  pointed.value ? `${words}, ${pointsText(amount.points)}` : words
const tiles = computed(() => {
  const s = sprint.value
  if (s === undefined) return []
  const held = s.planned.items + s.added.items - s.removed.items
  return [
    {
      label: 'Planned',
      amount: s.planned,
      note: noteOf(
        s.planned,
        s.removed.items === 0 ? 'at the start' : `${s.removed.items} taken out since`,
      ),
    },
    { label: 'Added mid-sprint', amount: s.added, note: noteOf(s.added, 'after the start') },
    {
      label: 'Done',
      amount: s.done,
      note: noteOf(s.done, `of ${held} ${held === 1 ? 'card' : 'cards'}`),
    },
    {
      label: running.value ? 'Still open' : 'Not finished',
      amount: s.unfinished,
      note: noteOf(s.unfinished, running.value ? 'so far' : 'moved on'),
    },
  ]
})

const cards = (outcome: SprintCard['outcome']): SprintCard[] =>
  detail.value?.cards.filter((c) => c.outcome === outcome) ?? []
// The ones carried along the most first: those are to split or to drop.
const open = computed(() => cards('unfinished').sort((a, b) => b.carried - a.carried))
const lists = computed(() =>
  [
    { key: 'open', title: running.value ? 'Still open' : 'Not finished', cards: open.value },
    { key: 'done', title: 'Done', cards: cards('done') },
    { key: 'removed', title: 'Taken out', cards: cards('removed') },
  ].filter((l) => l.cards.length > 0),
)

// Eight names do not fit under the bars on a phone; the number at their end tells them apart.
const shortName = (name: string): string => /\d+$/.exec(name)?.[0] ?? name
const ordinal = (n: number): string => `${n}${['th', 'st', 'nd', 'rd'][n > 3 ? 0 : n] ?? 'th'}`

const unit = ref<'items' | 'points'>('items')
const by = computed(() => (pointed.value ? unit.value : 'items'))
const planned = (s: SprintSummary): number => s.planned[by.value]
const added = (s: SprintSummary): number => s.added[by.value]
const done = (s: SprintSummary): number => s.done[by.value]
// What came in later sits on top of what was planned: done counts both, so beside the planned
// alone a sprint that left cards behind could look finished.
const whole = (s: SprintSummary): number => Math.round((planned(s) + added(s)) * 100) / 100
const most = computed(() => Math.max(1, ...props.sprints.map(whole)))
// What to plan the next one by: the usual sprint, not counting the one still running.
const usual = computed(() => {
  const over = props.sprints
    .filter((s) => s.state === 'closed')
    .map(done)
    .sort((a, b) => a - b)
  if (over.length < 2) return undefined
  const mid = Math.floor(over.length / 2)
  return Math.round(
    over.length % 2 === 1 ? (over[mid] ?? 0) : ((over[mid - 1] ?? 0) + (over[mid] ?? 0)) / 2,
  )
})
// What the page's Export takes (D239). The cards wait until those of the sprint picked are read.
const sheets = computed<Sheet[]>(() => {
  const d = detail.value
  return [
    ...(d === undefined || d.id !== picked.value
      ? []
      : [
          {
            label: `Cards of ${d.name}`,
            file: d.name.toLowerCase().replaceAll(/[^\p{L}\p{N}]+/gu, '-'),
            rows: sprintCardRows(d, props.names, pointed.value),
          },
        ]),
    {
      label: props.sprints.length === 1 ? 'This sprint' : `Last ${props.sprints.length} sprints`,
      file: 'sprints',
      rows: sprintRows(props.sprints, pointed.value),
    },
  ]
})
defineExpose({ sheets })
const unitText = (n: number): string =>
  by.value === 'points' ? pointsText(n) : `${n} ${n === 1 ? 'card' : 'cards'}`
</script>

<template>
  <div class="flex flex-wrap items-center gap-3 px-1">
    <USelect
      v-model="picked"
      :items="choices"
      :content="{ align: 'end' }"
      aria-label="Sprint"
      class="min-w-48"
    />
    <span v-if="sprint?.unestimated && pointed" class="text-sm text-muted">
      {{ sprint.unestimated }} not estimated
    </span>
  </div>
  <UAlert v-if="error" color="error" variant="subtle" :title="error" />
  <dl class="grid grid-cols-2 gap-4 lg:grid-cols-4">
    <div
      v-for="tile in tiles"
      :key="tile.label"
      class="flex flex-col gap-1 rounded-xl border border-default bg-default p-4"
    >
      <dt class="text-sm text-muted">{{ tile.label }}</dt>
      <dd class="text-3xl font-semibold text-highlighted">{{ tile.amount.items }}</dd>
      <dd class="text-sm text-muted">{{ tile.note }}</dd>
    </div>
  </dl>

  <div class="grid items-start gap-4 lg:grid-cols-2">
    <section
      aria-labelledby="sprint-cards-heading"
      class="flex min-w-0 flex-col gap-3 rounded-xl border border-default bg-default p-4"
    >
      <h3 id="sprint-cards-heading" class="font-semibold">Cards</h3>
      <p v-if="detail !== undefined && lists.length === 0" class="text-sm text-dimmed">
        No card is in it yet.
      </p>
      <div v-for="list in lists" :key="list.key" class="flex flex-col">
        <h4 class="text-sm text-muted">{{ list.title }}</h4>
        <ul :aria-label="list.title" class="flex flex-col divide-default max-sm:divide-y">
          <li v-for="card in list.cards" :key="card.ref">
            <UButton
              color="neutral"
              variant="ghost"
              block
              class="justify-start gap-2 text-start font-normal"
              @click="emit('open', card.ref)"
            >
              <!-- On a phone the title has the line below its key and badges to itself. -->
              <span class="flex min-w-0 flex-1 items-center gap-x-2 max-sm:flex-wrap">
                <span class="shrink-0 font-mono text-xs leading-5 text-dimmed">{{ card.ref }}</span>
                <span class="min-w-0 truncate max-sm:order-last max-sm:basis-full sm:flex-1">{{
                  card.title
                }}</span>
                <UTooltip
                  v-if="card.carried > 0 && card.outcome === 'unfinished'"
                  :text="`Not done in the ${card.carried === 1 ? 'sprint' : `${card.carried} sprints`} before`"
                  :delay-duration="100"
                >
                  <UBadge
                    :label="`${ordinal(card.carried + 1)} sprint`"
                    color="warning"
                    variant="subtle"
                    size="sm"
                    class="shrink-0"
                  />
                </UTooltip>
                <UTooltip
                  v-if="card.addedAt !== undefined"
                  :text="`Added ${new Date(card.addedAt).toLocaleDateString()}`"
                  :delay-duration="100"
                >
                  <UBadge
                    label="Added mid-sprint"
                    color="neutral"
                    variant="outline"
                    size="sm"
                    class="shrink-0"
                  />
                </UTooltip>
              </span>
              <EstimateBadge
                v-if="card.estimate !== undefined && estimates.length > 0"
                :points="card.estimate"
              />
              <span
                v-if="card.outcome === 'unfinished'"
                :class="[
                  'hidden shrink-0 rounded px-1.5 text-xs sm:inline',
                  props.colour(card.status),
                ]"
                >{{ props.names[card.status] ?? card.status }}</span
              >
            </UButton>
          </li>
        </ul>
      </div>
    </section>
    <section
      aria-labelledby="sprint-stuck-heading"
      class="flex min-w-0 flex-col gap-2 rounded-xl border border-default bg-default p-4"
    >
      <h3 id="sprint-stuck-heading" class="font-semibold">Stuck the longest</h3>
      <p class="text-sm text-muted">Working days in one status, this sprint.</p>
      <p v-if="detail !== undefined && detail.stuck.length === 0" class="text-sm text-dimmed">
        Nothing is stuck.
      </p>
      <StuckCards
        v-else-if="detail !== undefined"
        :cards="detail.stuck"
        :names="props.names"
        :colour="props.colour"
        @open="(ref) => emit('open', ref)"
      />
    </section>
  </div>

  <h3 class="px-1 pt-2 text-base font-semibold">
    {{ props.sprints.length === 1 ? 'Since this sprint' : `Last ${props.sprints.length} sprints` }}
  </h3>
  <section
    aria-labelledby="sprints-heading"
    class="flex min-w-0 flex-col gap-2 rounded-xl border border-default bg-default p-4"
  >
    <div class="flex items-center gap-4">
      <h4 id="sprints-heading" class="font-semibold">Planned and done</h4>
      <UTabs
        v-if="pointed"
        :model-value="unit"
        :items="[
          { label: 'Cards', value: 'items' },
          { label: 'Points', value: 'points' },
        ]"
        :content="false"
        @update:model-value="(v) => (unit = v === 'points' ? 'points' : 'items')"
        size="xs"
        class="ms-auto"
      />
    </div>
    <p class="text-sm text-muted">
      <template v-if="usual !== undefined"> Usually about {{ unitText(usual) }} done. </template>
      Click one to see it above.
    </p>
    <div
      class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted sm:gap-x-4 sm:text-sm"
    >
      <span class="flex items-center gap-1.5">
        <span class="size-2.5 rounded-xs bg-primary/40" aria-hidden="true" />Planned
      </span>
      <span class="flex items-center gap-1.5">
        <span
          class="size-2.5 rounded-xs bg-primary/15 ring ring-primary/40 ring-inset"
          aria-hidden="true"
        />Added mid-sprint
      </span>
      <span class="flex items-center gap-1.5">
        <span class="size-2.5 rounded-xs bg-primary" aria-hidden="true" />Done
      </span>
    </div>
    <ul class="flex border-b border-default">
      <li v-for="s in props.sprints" :key="s.id" class="min-w-0 max-w-32 flex-1">
        <!-- Bars of the chart, not a button to look at: the whole slot is what is clicked. -->
        <button
          type="button"
          :aria-label="`${s.name}: ${planned(s)} planned, ${added(s)} added mid-sprint, ${unitText(done(s))} done`"
          :aria-pressed="picked === s.id"
          class="flex h-40 w-full items-end justify-center gap-0.5 rounded-t-md hover:bg-elevated aria-pressed:bg-elevated"
          @click="picked = s.id"
        >
          <span class="flex h-full flex-col items-center justify-end gap-1">
            <span class="text-xs text-muted tabular-nums">{{ whole(s) }}</span>
            <span
              class="flex w-4 flex-col gap-0.5 overflow-hidden rounded-t sm:w-6"
              :style="{ height: `${(whole(s) / most) * 80}%` }"
            >
              <span
                v-if="added(s) > 0"
                class="rounded-t bg-primary/15 ring ring-primary/40 ring-inset"
                :style="{ flexGrow: added(s) }"
              />
              <span v-if="planned(s) > 0" class="bg-primary/40" :style="{ flexGrow: planned(s) }" />
            </span>
          </span>
          <span class="flex h-full flex-col items-center justify-end gap-1">
            <span class="text-xs text-muted tabular-nums">{{ done(s) }}</span>
            <span
              class="w-4 rounded-t bg-primary sm:w-6"
              :style="{ height: `${(done(s) / most) * 80}%` }"
            />
          </span>
        </button>
      </li>
    </ul>
    <div class="flex text-center text-xs text-muted" aria-hidden="true">
      <span v-for="s in props.sprints" :key="s.id" class="min-w-0 max-w-32 flex-1 truncate px-1">
        <span class="max-sm:hidden">{{ s.name }}</span>
        <span class="sm:hidden">{{ shortName(s.name) }}</span>
      </span>
    </div>
  </section>
</template>
