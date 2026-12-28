<script setup lang="ts">
import { computed } from 'vue'
import type { Item } from '../api'
import { renderMarkdown } from '../markdown'

// The texts a card has beside its description, e.g. its acceptance criteria (D153). One nobody
// filled in shows only as something to add, to whoever may.
const props = defineProps<{
  sections?: Item['sections'] | undefined
  owner: string
  editable: boolean
}>()
const emit = defineEmits<{ edit: [] }>()
const shown = computed(() =>
  (props.sections ?? [])
    .filter((s) => s.body !== '' || (s.id !== undefined && props.editable))
    .map((s) => ({ ...s, html: renderMarkdown(s.body, props.owner) })),
)
</script>

<template>
  <section
    v-for="s in shown"
    :key="s.id ?? s.name"
    class="flex flex-col gap-1"
    :aria-label="s.name"
  >
    <h3 class="text-sm font-semibold text-highlighted">{{ s.name }}</h3>
    <!-- eslint-disable-next-line vue/no-v-html -- markdown-it with html disabled -->
    <div v-if="s.body !== ''" class="markdown" v-html="s.html" />
    <UButton
      v-else
      label="Add"
      :aria-label="`Add ${s.name.toLowerCase()}`"
      icon="i-lucide-plus"
      color="neutral"
      variant="ghost"
      size="sm"
      class="-ms-2 self-start text-dimmed"
      @click="emit('edit')"
    />
  </section>
</template>
