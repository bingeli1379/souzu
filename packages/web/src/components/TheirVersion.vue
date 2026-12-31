<script setup lang="ts">
import { onMounted, useTemplateRef } from 'vue'
import type { Item } from '../api'
import TextSections from './TextSections.vue'

// What someone else saved on an item or a task while it was being edited, under the draft that
// saving again puts in its place.
defineProps<{ unit: Pick<Item, 'ref' | 'title' | 'body' | 'sections'> }>()
// Save sits at the end of the draft, so on a short window this opens out of sight.
const box = useTemplateRef('box')
onMounted(() => box.value?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
</script>

<template>
  <!-- Clear of the toast at the top that points here. -->
  <section
    ref="box"
    aria-label="Their version"
    class="scroll-mt-28 flex min-w-0 flex-col gap-3 rounded-xl border border-warning/50 bg-warning/5 p-4"
  >
    <p class="text-sm text-muted">Their version. Saving again replaces it with yours.</p>
    <h3 class="text-lg font-semibold break-words">{{ unit.title }}</h3>
    <TextSections :body="unit.body" :sections="unit.sections" :owner="unit.ref" :editable="false" />
  </section>
</template>
