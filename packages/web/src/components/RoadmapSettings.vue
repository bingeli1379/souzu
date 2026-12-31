<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { PHASE_COLOURS } from '@souzu/core'
import { ApiError, call, messageOf, sendJson } from '../api'
import ColourPicker from './ColourPicker.vue'
import SprintDates from './SprintDates.vue'

// What the roadmap is drawn with (D208, D209): its phase types, tags, the type counted at
// once, and holidays. Categories are changed on the roadmap itself.
export interface Settings {
  phaseTypes: { id: string; name: string; colour: string }[]
  tags: string[]
  counted: string
  holidays: { name: string; start: string; end: string }[]
  categories: { id: string; name: string }[]
  // On a tracker that holds epics' categories (R4): in labels with a prefix, or components.
  // Not on this page: few would know which to pick, so it is changed by asking the assistant,
  // and saving here keeps it as it is.
  categoriesIn?: { kind: 'labels'; prefix: string } | { kind: 'components' }
}

const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{
  settings: Settings
  version?: number | undefined
}>()
const emit = defineEmits<{ saved: [] }>()
const toast = useToast()

// A plain copy: the settings come in as a reactive proxy, which structuredClone refuses.
const copy = (s: Settings): Settings => JSON.parse(JSON.stringify(s)) as Settings
const draft = ref<Settings>(copy(props.settings))
// The version the draft started from, not the page's: that one may be read again meanwhile, and
// a save would then replace settings never shown here.
const version = ref(props.version)
watch(open, (now) => {
  if (!now) return
  draft.value = copy(props.settings)
  version.value = props.version
})
async function reload(): Promise<void> {
  try {
    const read = await call<{ settings: Settings; version?: number }>('/api/roadmap')
    draft.value = read.settings
    version.value = read.version
  } catch (e) {
    toast.add({ title: messageOf(e), color: 'error' })
  }
}
const countedItems = computed(() =>
  draft.value.phaseTypes.map((t) => ({ label: t.name || 'Unnamed', value: t.id })),
)

function addType(): void {
  const used = new Set(draft.value.phaseTypes.map((t) => t.colour))
  draft.value.phaseTypes.push({
    // Not randomUUID, which a page on plain http does not have (souzu start --host).
    id: crypto.getRandomValues(new Uint32Array(1))[0]!.toString(16).padStart(8, '0'),
    name: '',
    colour: PHASE_COLOURS.find((c) => !used.has(c)) ?? 'sky',
  })
}
function removeType(id: string): void {
  draft.value.phaseTypes = draft.value.phaseTypes.filter((t) => t.id !== id)
  if (draft.value.counted === id) draft.value.counted = draft.value.phaseTypes[0]?.id ?? ''
}
function addHoliday(): void {
  draft.value.holidays.push({ name: '', start: '', end: '' })
}

const saving = ref(false)
async function save(): Promise<void> {
  saving.value = true
  try {
    await call(
      '/api/roadmap/settings',
      sendJson('PUT', {
        ...(version.value === undefined ? {} : { version: version.value }),
        settings: draft.value,
      }),
    )
    toast.add({ title: 'Roadmap settings saved', color: 'success' })
    open.value = false
    emit('saved')
  } catch (e) {
    if (e instanceof ApiError && e.status === 409)
      toast.add({
        title: 'Someone else changed the roadmap settings meanwhile',
        description: 'Reload to see theirs; what you changed here is not kept.',
        color: 'error',
        actions: [{ label: 'Reload', onClick: () => void reload() }],
      })
    else toast.add({ title: messageOf(e), color: 'error' })
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    title="Roadmap settings"
    :dismissible="false"
    description="What the roadmap is drawn with on this board."
    :ui="{ content: 'sm:max-w-2xl', description: 'pe-8' }"
  >
    <template #body>
      <form class="flex flex-col gap-5" @submit.prevent="save">
        <UFormField
          label="Phase types"
          description="Each phase is one of these. A type a phase still is can't be removed."
        >
          <ul class="flex flex-col gap-2">
            <li v-for="t in draft.phaseTypes" :key="t.id" class="flex items-center gap-2">
              <UInput
                v-model="t.name"
                placeholder="Name"
                :aria-label="`Phase type ${t.name || 'name'}`"
                class="flex-1"
              />
              <ColourPicker
                v-model="t.colour"
                :colours="PHASE_COLOURS"
                :of="t.name || 'the type'"
              />
              <UButton
                icon="i-lucide-trash-2"
                :aria-label="`Remove ${t.name}`"
                color="neutral"
                variant="ghost"
                :disabled="draft.phaseTypes.length === 1"
                @click="removeType(t.id)"
              />
            </li>
          </ul>
          <UButton
            label="Add a phase type"
            icon="i-lucide-plus"
            color="neutral"
            variant="ghost"
            size="sm"
            class="mt-1 -ms-2"
            @click="addType"
          />
        </UFormField>
        <UFormField
          label="Tags"
          description="What an epic's scope can be marked, such as MVP. Click a tag on the roadmap to pick another."
        >
          <UInputTags
            v-model="draft.tags"
            placeholder="Add a tag"
            aria-label="Tags"
            class="w-full"
          />
        </UFormField>
        <UFormField
          label="Bottom row counts"
          description="How many epics are in this phase at the same time, column by column: with Dev, how many are being built each week."
        >
          <USelect v-model="draft.counted" :items="countedItems" class="w-full" />
        </UFormField>
        <UFormField label="Holidays" description="Hatched on the roadmap. Both days count.">
          <ul class="flex flex-col gap-2">
            <li v-for="(h, i) in draft.holidays" :key="i" class="flex items-center gap-2">
              <UInput v-model="h.name" placeholder="Name" aria-label="Holiday name" class="w-40" />
              <SprintDates
                :model-value="{ start: h.start, end: h.end }"
                :name="`Days of ${h.name || 'the holiday'}`"
                class="min-w-0 flex-1"
                @update:model-value="(d) => Object.assign(h, d)"
              />
              <UButton
                icon="i-lucide-trash-2"
                :aria-label="`Remove ${h.name || 'the holiday'}`"
                color="neutral"
                variant="ghost"
                @click="draft.holidays.splice(i, 1)"
              />
            </li>
          </ul>
          <UButton
            label="Add a holiday"
            icon="i-lucide-plus"
            color="neutral"
            variant="ghost"
            size="sm"
            class="mt-1 -ms-2"
            @click="addHoliday"
          />
        </UFormField>
      </form>
    </template>
    <template #footer>
      <span class="ms-auto flex gap-2">
        <UButton label="Cancel" color="neutral" variant="ghost" @click="open = false" />
        <UButton label="Save" :loading="saving" @click="save" />
      </span>
    </template>
  </UModal>
</template>
