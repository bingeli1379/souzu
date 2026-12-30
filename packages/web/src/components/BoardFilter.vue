<script setup lang="ts">
import { NO_EPIC, type CardFilter, type PlacedEpics } from '@souzu/core'
import { computed } from 'vue'
import type { Item } from '../api'

// What narrows the cards shown (D220), over the columns. Only the viewer's own view changes.
const props = defineProps<{ places: PlacedEpics; items: Item[] }>()
const filter = defineModel<Required<CardFilter>>({ required: true })

// An epic closed on the tracker is no longer listed, while its cards may still be here.
const epics = computed(() => {
  const known = new Map(props.places.epics.map((e) => [e.ref, e.title]))
  for (const { epic } of props.items) if (epic) known.set(epic.ref, epic.title)
  return known.size === 0
    ? []
    : [
        { label: 'No epic', value: NO_EPIC },
        ...[...known].map(([ref, title]) => ({ label: title, value: ref })),
      ]
})
const picks = computed(() =>
  [
    { key: 'epics' as const, label: 'Epic', items: epics.value },
    {
      key: 'categories' as const,
      label: 'Category',
      items: props.places.categories.map((c) => ({ label: c.name, value: c.id })),
    },
    {
      key: 'tags' as const,
      label: 'Tag',
      // A tag no epic wears would only ever empty the board.
      items: props.places.tags
        .filter((t) => props.places.epics.some((e) => e.tag === t))
        .map((t) => ({ label: t, value: t })),
    },
  ].filter((p) => p.items.length > 0),
)
const active = computed(
  () =>
    filter.value.text.trim() !== '' ||
    [filter.value.epics, filter.value.categories, filter.value.tags].some((p) => p.length > 0),
)
const set = (part: Partial<CardFilter>): void => {
  filter.value = { ...filter.value, ...part }
}
</script>

<template>
  <div role="search" aria-label="Filter cards" class="mb-3 flex flex-wrap items-center gap-2">
    <UInput
      :model-value="filter.text"
      icon="i-lucide-search"
      placeholder="Search by title or ref"
      aria-label="Search cards"
      class="w-56 max-sm:w-full"
      @update:model-value="(v) => set({ text: String(v) })"
    />
    <USelectMenu
      v-for="p in picks"
      :key="p.key"
      :model-value="[...filter[p.key]]"
      :items="p.items"
      value-key="value"
      multiple
      clear
      :placeholder="p.label"
      :aria-label="p.label"
      :search-input="{ placeholder: `Search ${p.label.toLowerCase()}` }"
      :content="{ align: 'end' }"
      :variant="filter[p.key].length > 0 ? 'soft' : 'outline'"
      :ui="{ content: 'min-w-48' }"
      class="w-40 max-sm:w-auto max-sm:min-w-0 max-sm:flex-1"
      @update:model-value="(v: string[]) => set({ [p.key]: v })"
    />
    <UButton
      v-if="active"
      label="Clear filters"
      icon="i-lucide-x"
      color="neutral"
      variant="ghost"
      @click="filter = { text: '', epics: [], categories: [], tags: [] }"
    />
  </div>
</template>
