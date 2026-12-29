<script setup lang="ts">
// An item's title in a row of a list. It opens the item, and its ::after covers the whole row,
// as on a card of the board, so a click anywhere does; the row is relative, and what else can
// be pressed in it sits above with z-10. On a phone every row is two lines, whatever it wears: the
// ref, the epic and the buttons above, the title below, and beside it what is max-sm:order-3.
defineProps<{ title: string }>()
const emit = defineEmits<{ open: [] }>()
</script>

<template>
  <span class="order-1 basis-full sm:hidden" aria-hidden="true" />
  <button
    type="button"
    class="min-w-0 flex-1 max-sm:order-2 cursor-pointer truncate text-start after:absolute after:inset-0 after:rounded-lg hover:text-primary focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-primary"
    @click="emit('open')"
  >
    {{ title }}
  </button>
</template>
