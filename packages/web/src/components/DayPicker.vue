<script setup lang="ts">
import { DateFormatter, getLocalTimeZone } from '@internationalized/date'
import { computed, ref } from 'vue'
import { toCalendar, toDay } from '../day'

// One day, picked on a calendar: picking it is the choice, with nothing to confirm. The trigger
// can be another face for the day through the slot.
defineOptions({ inheritAttrs: false })
const model = defineModel<string>({ required: true })
const { placeholder = 'Pick a day', max } = defineProps<{
  // What the button is called to a screen reader.
  name: string
  placeholder?: string
  clearable?: boolean
  // The last day that can be picked.
  max?: string
  size?: 'xs' | 'sm' | 'md'
  variant?: 'outline' | 'ghost'
  disabled?: boolean
}>()
const open = ref(false)
const shown = new DateFormatter(navigator.language, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})
const day = computed(() => toCalendar(model.value))
const label = computed(() =>
  day.value === undefined ? placeholder : shown.format(day.value.toDate(getLocalTimeZone())),
)
// Left out rather than undefined, which the calendar's types refuse.
const limits = computed(() => {
  const last = max === undefined ? undefined : toCalendar(max)
  return {
    ...(day.value === undefined ? {} : { modelValue: day.value, defaultPlaceholder: day.value }),
    ...(last === undefined ? {} : { maxValue: last }),
  }
})
function pick(to: string): void {
  model.value = to
  open.value = false
}
</script>

<template>
  <UPopover v-model:open="open" :content="{ align: 'end' }">
    <UButton
      v-bind="$attrs"
      :aria-label="model === '' ? name : `${name}: ${model}`"
      :disabled="disabled"
      color="neutral"
      :variant="variant ?? 'outline'"
      :size="size ?? 'md'"
    >
      <slot>
        <UIcon name="i-lucide-calendar" class="size-4 shrink-0 text-dimmed" />
        <span class="truncate">{{ label }}</span>
      </slot>
    </UButton>
    <template #content>
      <div class="flex flex-col p-2">
        <UCalendar
          prevent-deselect
          v-bind="limits"
          @update:model-value="(d) => d && 'day' in d && pick(toDay(d))"
        />
        <UButton
          v-if="clearable && model !== ''"
          label="Clear"
          color="neutral"
          variant="ghost"
          size="sm"
          class="self-end"
          @click="pick('')"
        />
      </div>
    </template>
  </UPopover>
</template>
