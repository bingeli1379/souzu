<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { call, messageOf, sendJson } from '../api'

// Cards from a Jira CSV export (D229): the file is read into a guess at what each type and
// status is here, looked over, and only then brought in.
const props = defineProps<{ stations: { id: string; name: string }[] }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ imported: [] }>()

type As = 'item' | 'epic' | 'task' | 'skip'
interface Plan {
  types: { name: string; count: number; as: As }[]
  statuses: { name: string; count: number; to: string }[]
  fields: { name: string; count: number; picked: boolean }[]
  existing: string[]
  unread: number
}
interface Result {
  epics: number
  items: string[]
  tasks: string[]
  existing: string[]
  failed: { ref: string; reason: string }[]
  unknown: string[]
  paused: boolean
}
const AS: { label: string; value: As }[] = [
  { label: 'Card', value: 'item' },
  { label: 'Epic', value: 'epic' },
  { label: 'Task of a card', value: 'task' },
  { label: 'Leave out', value: 'skip' },
]
const PLACES = [
  { label: 'The board', value: 'board' },
  { label: 'The backlog', value: 'backlog' },
]

const fileName = ref('')
const csv = ref('')
const plan = ref<Plan>()
const result = ref<Result>()
const to = ref('board')
const busy = ref(false)
const error = ref('')
const input = ref<HTMLInputElement>()

watch(open, (isOpen) => {
  if (!isOpen) return
  fileName.value = ''
  csv.value = ''
  plan.value = undefined
  result.value = undefined
  to.value = 'board'
  error.value = ''
})
const stationItems = computed(() => props.stations.map((s) => ({ label: s.name, value: s.id })))
const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`

async function choose(e: Event): Promise<void> {
  const field = e.target as HTMLInputElement
  const file = field.files?.[0]
  // The same file again is a change too, e.g. after exporting it anew.
  field.value = ''
  if (file === undefined) return
  busy.value = true
  error.value = ''
  plan.value = undefined
  fileName.value = file.name
  try {
    csv.value = await file.text()
    plan.value = await call<Plan>('/api/import/jira/plan', sendJson('POST', { csv: csv.value }))
  } catch (err) {
    error.value = messageOf(err)
  } finally {
    busy.value = false
  }
}
async function bringIn(): Promise<void> {
  const p = plan.value
  if (p === undefined) return
  busy.value = true
  error.value = ''
  try {
    result.value = await call<Result>(
      '/api/import/jira',
      sendJson('POST', {
        csv: csv.value,
        types: Object.fromEntries(p.types.map((t) => [t.name, t.as])),
        statuses: Object.fromEntries(p.statuses.map((s) => [s.name, s.to])),
        fields: p.fields.filter((f) => f.picked).map((f) => f.name),
        to: to.value,
      }),
    )
    emit('imported')
  } catch (err) {
    error.value = messageOf(err)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    title="Import from Jira"
    :dismissible="false"
    description="In Jira, list the issues and export them as CSV with all fields. Cards keep their Jira refs; changes made later on either side stay there."
    :ui="{ content: 'sm:max-w-2xl', description: 'pe-8' }"
  >
    <template #body>
      <div v-if="result" class="flex flex-col gap-3 text-sm" role="status">
        <p>
          Brought in {{ plural(result.items.length, 'card') }},
          {{ plural(result.tasks.length, 'task') }} and {{ plural(result.epics, 'new epic') }}.
        </p>
        <p v-if="result.existing.length > 0">
          Already here, left alone: {{ result.existing.join(', ') }}.
        </p>
        <p v-if="result.unknown.length > 0">
          Assigned to nobody, since no one here has the name: {{ result.unknown.join(', ') }}.
        </p>
        <UAlert
          v-if="result.paused"
          color="warning"
          variant="subtle"
          title="The engine is paused, so no agent starts on these cards yet"
          description="Look over the board, then press Resume."
        />
        <UAlert
          v-if="result.failed.length > 0"
          color="error"
          variant="subtle"
          title="These did not come in whole"
        >
          <template #description>
            <ul>
              <li v-for="f in result.failed" :key="f.ref">{{ f.ref }}: {{ f.reason }}</li>
            </ul>
          </template>
        </UAlert>
      </div>
      <div v-else class="flex flex-col gap-5">
        <span class="flex items-center gap-3">
          <UButton
            label="Choose a file"
            icon="i-lucide-file-up"
            color="neutral"
            variant="outline"
            :loading="busy && !plan"
            @click="input?.click()"
          />
          <span class="truncate text-sm text-muted">{{ fileName || 'The CSV from Jira' }}</span>
          <input
            ref="input"
            type="file"
            accept=".csv,text/csv"
            class="hidden"
            aria-label="Jira export"
            @change="choose"
          />
        </span>
        <UAlert v-if="error" color="error" variant="subtle" :title="error" />
        <template v-if="plan">
          <section aria-label="Issue types" class="flex flex-col gap-2">
            <h3 class="text-sm font-semibold text-highlighted">Issue types</h3>
            <div v-for="t in plan.types" :key="t.name" class="grid grid-cols-2 items-center gap-3">
              <span class="text-sm">
                {{ t.name || 'No type' }} <span class="text-muted">({{ t.count }})</span>
              </span>
              <USelect v-model="t.as" :items="AS" :aria-label="`${t.name} comes in as`" />
            </div>
          </section>
          <section aria-label="Statuses" class="flex flex-col gap-2">
            <h3 class="text-sm font-semibold text-highlighted">Statuses</h3>
            <div
              v-for="s in plan.statuses"
              :key="s.name"
              class="grid grid-cols-2 items-center gap-3"
            >
              <span class="text-sm">
                {{ s.name || 'No status' }} <span class="text-muted">({{ s.count }})</span>
              </span>
              <USelect v-model="s.to" :items="stationItems" :aria-label="`${s.name} goes to`" />
            </div>
          </section>
          <section
            v-if="plan.fields.length > 0"
            aria-label="Other fields"
            class="flex flex-col gap-2"
          >
            <h3 class="text-sm font-semibold text-highlighted">Put under the description</h3>
            <UCheckbox
              v-for="f in plan.fields"
              :key="f.name"
              :model-value="f.picked"
              :label="`${f.name} (${f.count})`"
              @update:model-value="(v) => (f.picked = v === true)"
            />
          </section>
          <UFormField label="Put the cards on">
            <USelect v-model="to" :items="PLACES" class="w-full" />
          </UFormField>
          <p v-if="plan.existing.length > 0" class="text-sm text-muted">
            Already here and left alone: {{ plan.existing.join(', ') }}.
          </p>
          <p v-if="plan.unread > 0" class="text-sm text-muted">
            {{ plural(plan.unread, 'due date') }} could not be read and will be left out.
          </p>
        </template>
      </div>
    </template>
    <template #footer>
      <span class="ms-auto flex gap-2">
        <UButton v-if="result" label="Close" @click="open = false" />
        <template v-else>
          <UButton label="Cancel" color="neutral" variant="ghost" @click="open = false" />
          <UButton label="Import" :disabled="!plan" :loading="busy && !!plan" @click="bringIn" />
        </template>
      </span>
    </template>
  </UModal>
</template>
