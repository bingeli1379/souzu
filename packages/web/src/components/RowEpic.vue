<script setup lang="ts">
import { epicColour } from '../palette'

// The epic of an item in a row of a list. On a phone it gives way to the buttons beside it, so a
// long name never takes a line of its own.
defineProps<{ epic: { ref: string; title: string } }>()
</script>

<template>
  <span class="flex min-w-0 max-sm:flex-1">
    <UBadge
      :label="epic.title"
      color="neutral"
      variant="outline"
      size="sm"
      :class="['max-w-48 min-w-0', epicColour(epic.ref)]"
    />
  </span>
</template>
