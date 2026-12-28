<script setup lang="ts">
// An item's title in a row of a list. It opens the item, and its ::after covers the whole row,
// as on a card of the board, so a click anywhere does; the row is relative, and what else can
// be pressed in it sits above with z-10. On a phone the row wraps: the ref and the title take the
// first line, the badges and buttons (max-sm:order-1) the second, or a long epic would leave the
// title no room.
defineProps<{ title: string }>()
const emit = defineEmits<{ open: [] }>()
</script>

<template>
  <button
    type="button"
    class="min-w-0 flex-1 max-sm:basis-2/3 cursor-pointer truncate text-start after:absolute after:inset-0 after:rounded-lg hover:text-primary focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-primary"
    @click="emit('open')"
  >
    {{ title }}
  </button>
</template>
