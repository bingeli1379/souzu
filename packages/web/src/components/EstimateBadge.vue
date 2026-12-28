<script setup lang="ts">
import { estimateLabel } from '@souzu/core'
import { computed } from 'vue'
import { estimates } from '../estimates'

// How big an item is (D236), by the board's own name for it.
const props = defineProps<{ points: number }>()
const label = computed(() => estimateLabel(props.points, estimates.value))
const said = computed(() => `${props.points} ${props.points === 1 ? 'point' : 'points'}`)
</script>

<template>
  <!-- Above the card's click overlay, or hovering it would never reach the tooltip. -->
  <UTooltip :text="`Estimated at ${said}`" :delay-duration="100">
    <!-- Round, as nothing beside it on a card is: a number alone still reads as the estimate. -->
    <UBadge
      :label="label"
      color="neutral"
      variant="soft"
      size="sm"
      class="relative z-10 h-5 min-w-5 shrink-0 justify-center rounded-full px-1.5 tabular-nums"
    />
  </UTooltip>
</template>
