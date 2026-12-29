<script setup lang="ts">
// Opens the dialog that completes a sprint. On a phone it is short enough to stay beside the
// sprint's name, and is still read out in full.
defineProps<{ loading?: boolean }>()
const emit = defineEmits<{ click: [] }>()
</script>

<template>
  <UButton
    aria-label="Complete sprint"
    icon="i-lucide-flag"
    color="neutral"
    variant="outline"
    size="sm"
    class="shrink-0"
    :ui="{ leadingIcon: loading ? '' : 'max-sm:hidden' }"
    :loading="loading"
    @click="emit('click')"
  >
    <span>Complete<span class="max-sm:hidden"> sprint</span></span>
  </UButton>
</template>
