<script setup lang="ts">
import { computed } from 'vue'
import { dayOf } from '../sprint'

// The day an item is due (D228), red once it has passed and the item is not done.
const props = defineProps<{ day: string; done: boolean }>()
const today = dayOf(new Date().toISOString())
const late = computed(() => !props.done && props.day < today)
const shown = computed(() =>
  new Date(`${props.day}T00:00:00`).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(props.day.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }),
  }),
)
</script>

<template>
  <!-- Above the card's click overlay, or hovering it would never reach the tooltip. -->
  <UTooltip :text="late ? `Was due ${shown}` : `Due ${shown}`" :delay-duration="100">
    <UBadge
      :label="shown"
      icon="i-lucide-calendar"
      :color="late ? 'error' : 'neutral'"
      :variant="late ? 'subtle' : 'outline'"
      size="sm"
      class="relative z-10 shrink-0"
    />
  </UTooltip>
</template>
