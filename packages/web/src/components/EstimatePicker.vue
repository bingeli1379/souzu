<script setup lang="ts">
import { computed } from 'vue'
import { call, messageOf, sendJson, type Item } from '../api'
import { estimates } from '../estimates'
import { mayChange } from '../viewer'
import EstimateBadge from './EstimateBadge.vue'

// Picks how big an item is from the board's scale (D236). It saves on its own and hands back the
// item, so a card's detail and a row of the backlog do it the same way.
const props = defineProps<{ item: Item }>()
const emit = defineEmits<{ updated: [item: Item] }>()
const toast = useToast()

async function set(estimate: number | null): Promise<void> {
  if (estimate === (props.item.estimate ?? null)) return
  try {
    emit(
      'updated',
      await call<Item>(
        `/api/items/${encodeURIComponent(props.item.ref)}/estimate`,
        sendJson('PUT', { estimate }),
      ),
    )
  } catch (e) {
    toast.add({ title: messageOf(e), color: 'error' })
  }
}
const choices = computed(() => [
  estimates.value.map(({ label, points }) => ({
    label,
    ...(label === String(points) ? {} : { kbds: [String(points)] }),
    type: 'checkbox' as const,
    checked: props.item.estimate === points,
    onSelect: () => void set(points),
  })),
  ...(props.item.estimate === undefined
    ? []
    : [[{ label: 'Clear', icon: 'i-lucide-x', onSelect: () => void set(null) }]]),
])
</script>

<template>
  <UDropdownMenu v-if="mayChange" :items="choices" :content="{ align: 'end' }">
    <UButton
      color="neutral"
      variant="ghost"
      size="xs"
      class="relative z-10 h-7"
      :aria-label="`Estimate of ${item.ref}`"
    >
      <EstimateBadge v-if="item.estimate !== undefined" :points="item.estimate" />
      <slot v-else><span class="font-normal text-dimmed">None</span></slot>
    </UButton>
  </UDropdownMenu>
  <EstimateBadge v-else-if="item.estimate !== undefined" :points="item.estimate" />
  <slot v-else name="none" />
</template>
