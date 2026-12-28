<script setup lang="ts">
import { computed } from 'vue'
import type { Item } from '../api'
import { renderMarkdown } from '../markdown'

// A card's description among the texts it has beside it (D153). What is agreed on, as its
// acceptance criteria, comes first and in a frame of its own (D237); what is only read, as the
// issue a card came from, comes after. An empty one shows as something to add, to whoever may.
const props = defineProps<{
  body: string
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
const own = computed(() => shown.value.filter((s) => s.id !== undefined))
const read = computed(() => shown.value.filter((s) => s.id === undefined))
const description = computed(() => renderMarkdown(props.body, props.owner))
</script>

<template>
  <div class="flex flex-col gap-6">
    <section
      v-for="s in own"
      :key="s.id"
      class="flex flex-col gap-2 rounded-xl border border-default bg-elevated/50 px-4 py-3"
      :aria-label="s.name"
    >
      <h3 class="flex items-center gap-1.5 text-sm font-semibold text-highlighted">
        <UIcon name="i-lucide-list-checks" class="size-4 text-primary" />
        {{ s.name }}
      </h3>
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
    <section class="flex flex-col gap-2" aria-label="Description">
      <h3 v-if="shown.length > 0" class="text-sm font-semibold text-highlighted">Description</h3>
      <!-- eslint-disable-next-line vue/no-v-html -- markdown-it with html disabled -->
      <div v-if="body" class="markdown" v-html="description" />
      <p v-else class="text-sm text-muted">No description.</p>
    </section>
    <section v-for="s in read" :key="s.name" class="flex flex-col gap-2" :aria-label="s.name">
      <h3 class="text-sm font-semibold text-highlighted">{{ s.name }}</h3>
      <!-- eslint-disable-next-line vue/no-v-html -- markdown-it with html disabled -->
      <div class="markdown" v-html="s.html" />
    </section>
  </div>
</template>
