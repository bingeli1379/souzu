<script setup lang="ts">
import {
  CalendarDate,
  DateFormatter,
  getLocalTimeZone,
  type DateValue,
} from '@internationalized/date'
import { computed, onMounted, onUnmounted, ref } from 'vue'

// A sprint's first and last day, picked on one calendar: the start, then the end (D202). Days
// are kept as a date input would, YYYY-MM-DD, empty when there is none.
const model = defineModel<{ start: string; end: string }>({ required: true })
const { name = 'Sprint days' } = defineProps<{
  // Whether the days can be taken off, leaving them to the start.
  clearable?: boolean
  // What the button is called to a screen reader.
  name?: string
}>()

const toCalendar = (day: string): CalendarDate | undefined => {
  const [y, m, d] = day.split('-').map(Number)
  return y === undefined || m === undefined || d === undefined || day === ''
    ? undefined
    : new CalendarDate(y, m, d)
}
const toDay = (date: DateValue): string =>
  new CalendarDate(date.year, date.month, date.day).toString()

const range = computed({
  get: () => ({ start: toCalendar(model.value.start), end: toCalendar(model.value.end) }),
  set: (
    picked: { start?: DateValue | null | undefined; end?: DateValue | null | undefined } | null,
  ) => {
    model.value = {
      start: picked?.start ? toDay(picked.start) : '',
      end: picked?.end ? toDay(picked.end) : '',
    }
  },
})

const shown = new DateFormatter(navigator.language, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})
const label = computed(() => {
  const { start, end } = range.value
  if (start === undefined) return 'Pick the days'
  const from = shown.format(start.toDate(getLocalTimeZone()))
  if (end === undefined) return `${from} – pick the last day`
  const days = end.compare(start) + 1
  return `${from} – ${shown.format(end.toDate(getLocalTimeZone()))} · ${days} ${days === 1 ? 'day' : 'days'}`
})

// Two months side by side where there is room for them.
const wide = ref(false)
let media: MediaQueryList | undefined
const follow = () => (wide.value = media?.matches ?? false)
onMounted(() => {
  media = window.matchMedia('(min-width: 640px)')
  follow()
  media.addEventListener('change', follow)
})
onUnmounted(() => media?.removeEventListener('change', follow))
</script>

<template>
  <!-- Days of the next or last month are hidden: beside a second month they showed twice. -->
  <span class="flex items-center gap-2">
    <UPopover :content="{ align: 'start' }">
      <UButton
        :label="label"
        icon="i-lucide-calendar"
        color="neutral"
        variant="outline"
        :aria-label="name"
        class="min-w-0 flex-1 justify-start"
        :ui="{ label: 'truncate' }"
      />
      <template #content>
        <UCalendar
          v-model="range"
          range
          :number-of-months="wide ? 2 : 1"
          :ui="{ cellTrigger: 'data-outside-view:invisible' }"
          v-bind="range.start === undefined ? {} : { defaultPlaceholder: range.start }"
          class="p-2"
        />
      </template>
    </UPopover>
    <UButton
      v-if="clearable && model.start !== ''"
      label="Clear"
      color="neutral"
      variant="ghost"
      size="sm"
      @click="model = { start: '', end: '' }"
    />
  </span>
</template>
