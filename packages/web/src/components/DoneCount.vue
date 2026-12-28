<script setup lang="ts">
// How many items under an epic or a category are done (D221); nothing without items.
defineProps<{ of: string; done: number; total: number }>()
</script>

<template>
  <span
    v-if="total > 0"
    role="img"
    :aria-label="`${done} of ${total} items done in ${of}`"
    :title="`${done} of ${total} items done`"
    class="shrink-0 text-xs tabular-nums"
    :class="done === total ? 'font-medium text-success' : 'text-muted'"
    >{{ done }}/{{ total }}</span
  >
</template>
