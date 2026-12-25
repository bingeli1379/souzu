<script setup lang="ts">
import { useCopy } from '../clipboard'

// A plugin picked on a settings page that this engine does not have yet: the command that
// adds it, and a way to look again once it ran, without reopening the page.
defineProps<{ label: string; install: string }>()
const emit = defineEmits<{ checkAgain: [] }>()
const copy = useCopy()
</script>

<template>
  <UAlert color="warning" variant="subtle" :title="`${label} is not installed on this engine`">
    <template #description>
      <span class="flex flex-col items-start gap-2">
        <span class="flex items-start gap-2 self-stretch">
          <code class="min-w-0 flex-1 font-mono text-xs break-all">{{ install }}</code>
          <UButton
            icon="i-lucide-copy"
            aria-label="Copy"
            color="neutral"
            variant="ghost"
            size="xs"
            @click="copy(install)"
          />
        </span>
        <UButton
          label="Check again"
          color="neutral"
          variant="outline"
          size="xs"
          @click="emit('checkAgain')"
        />
      </span>
    </template>
  </UAlert>
</template>
