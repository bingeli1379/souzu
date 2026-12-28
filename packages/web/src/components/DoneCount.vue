<script setup lang="ts">
// How many items under an epic or a category are done (D221); nothing without items.
defineProps<{ of: string; done: number; total: number }>()
</script>

<template>
  <UTooltip v-if="total > 0" :text="`${done} of ${total} items done`" :delay-duration="100">
    <span
      role="img"
      :aria-label="`${done} of ${total} items done in ${of}`"
      class="shrink-0 text-xs tabular-nums"
      :class="done === total ? 'font-medium text-success' : 'text-muted'"
      >{{ done }}/{{ total }}</span
    >
  </UTooltip>
</template>
