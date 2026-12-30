<script setup lang="ts">
import type { Stuck } from '@souzu/core'

// Cards by how long they stayed in one status, the longest first (D231). One opens on a click.
defineProps<{
  cards: Stuck[]
  names: Record<string, string>
  colour: (status: string) => string
}>()
const emit = defineEmits<{ open: [ref: string] }>()
const daysText = (days: number): string => {
  const shown = days < 0.05 ? '<0.1' : String(Math.round(days * 10) / 10)
  return `${shown} ${shown === '1' ? 'day' : 'days'}`
}
</script>

<template>
  <ul class="flex flex-col divide-y divide-default">
    <li v-for="card in cards" :key="card.ref">
      <UButton
        color="neutral"
        variant="ghost"
        block
        class="justify-start gap-3 text-start font-normal"
        @click="emit('open', card.ref)"
      >
        <span class="flex min-w-0 flex-1 flex-col sm:flex-row sm:items-center sm:gap-3">
          <span class="shrink-0 font-mono text-xs whitespace-nowrap text-dimmed sm:min-w-16">{{
            card.ref
          }}</span>
          <span class="min-w-0 truncate">{{ card.title }}</span>
        </span>
        <span :class="['hidden shrink-0 rounded px-1.5 text-xs sm:inline', colour(card.status)]">{{
          names[card.status] ?? card.status
        }}</span>
        <span class="min-w-16 shrink-0 text-end font-medium tabular-nums">
          {{ daysText(card.days) }}
        </span>
      </UButton>
    </li>
  </ul>
</template>
