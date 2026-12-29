<script lang="ts">
// Rows to take to a spreadsheet, the header first; file is its name without the day.
export interface Sheet {
  // Says which it is, where a page has more than one.
  label?: string
  file: string
  rows: string[][]
}
</script>

<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import { computed } from 'vue'
import { messageOf } from '../api'
import { download } from '../download'
import { toCsv, toTsv } from '../spreadsheet'

// The Export button of a page (D210, D239): each sheet as a file or as a table to paste, made
// here of what the page already read.
const props = defineProps<{ sheets: Sheet[]; today: string; more?: DropdownMenuItem[] }>()
const toast = useToast()

async function copy(rows: string[][]): Promise<void> {
  // Browsers leave it out of a page on plain http, such as a board opened over the wifi.
  if (navigator.clipboard === undefined) {
    toast.add({
      title: 'This browser only copies over https or on localhost',
      description: 'Download the CSV instead.',
      color: 'warning',
    })
    return
  }
  try {
    await navigator.clipboard.writeText(toTsv(rows))
    toast.add({
      title: 'Copied',
      description: 'Paste it into Google Sheets or Excel: it splits into columns.',
      color: 'success',
    })
  } catch (e) {
    toast.add({ title: messageOf(e), color: 'error' })
  }
}
const items = computed<DropdownMenuItem[][]>(() => [
  ...props.sheets.map(({ label, file, rows }) => [
    ...(label === undefined ? [] : [{ label, type: 'label' as const }]),
    {
      label: 'Download CSV',
      icon: 'i-lucide-file-spreadsheet',
      onSelect: () => download(`${file}-${props.today}.csv`, 'text/csv;charset=utf-8', toCsv(rows)),
    },
    {
      label: 'Copy as table',
      icon: 'i-lucide-clipboard-copy',
      onSelect: () => void copy(rows),
    },
  ]),
  ...(props.more === undefined ? [] : [props.more]),
])
</script>

<template>
  <UDropdownMenu :items="items" :content="{ align: 'end' }">
    <UButton
      label="Export"
      aria-label="Export"
      icon="i-lucide-download"
      trailing-icon="i-lucide-chevron-down"
      color="neutral"
      variant="outline"
      size="sm"
      :ui="{ label: 'max-sm:hidden' }"
    />
  </UDropdownMenu>
</template>
