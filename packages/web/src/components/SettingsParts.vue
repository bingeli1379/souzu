<script setup lang="ts">
import { computed } from 'vue'

// The parts of a settings export to tick (D167, D196): the instance's own first, then each
// board's flow and tracker under the board's name, with room beside it for Import's target.
const props = defineProps<{
  parts: { pick: string; label: string; board?: { id: string; name: string } }[]
}>()
const picks = defineModel<string[]>({ required: true })

const instanceParts = computed(() => props.parts.filter((p) => p.board === undefined))
const boards = computed(() => {
  const byId = new Map<string, { id: string; name: string; parts: typeof props.parts }>()
  for (const p of props.parts) {
    if (p.board === undefined) continue
    const group = byId.get(p.board.id) ?? { ...p.board, parts: [] }
    group.parts.push(p)
    byId.set(p.board.id, group)
  }
  return [...byId.values()]
})

function toggle(pick: string, on: boolean): void {
  picks.value = on ? [...picks.value, pick] : picks.value.filter((p) => p !== pick)
}
</script>

<template>
  <section aria-label="Parts" class="flex flex-col gap-3">
    <h3 class="font-semibold text-highlighted">Parts</h3>
    <UCheckbox
      v-for="p in instanceParts"
      :key="p.pick"
      :model-value="picks.includes(p.pick)"
      :label="p.label"
      @update:model-value="(on) => toggle(p.pick, on === true)"
    />
    <div
      v-for="b in boards"
      :key="b.id"
      role="group"
      :aria-label="`Board ${b.name}`"
      class="flex flex-col gap-2"
    >
      <div class="flex items-center gap-3">
        <span class="text-sm font-medium text-highlighted">{{ b.name }}</span>
        <slot name="board" :board="b" />
      </div>
      <UCheckbox
        v-for="p in b.parts"
        :key="p.pick"
        class="ps-4"
        :model-value="picks.includes(p.pick)"
        :label="p.label"
        @update:model-value="(on) => toggle(p.pick, on === true)"
      />
    </div>
  </section>
</template>
