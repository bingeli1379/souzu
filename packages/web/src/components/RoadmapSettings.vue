<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ApiError, call, messageOf, sendJson } from '../api'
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
  categoriesIn?: { kind: 'labels'; prefix: string } | { kind: 'components' }
}

const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{
  settings: Settings
  version?: number | undefined
  // Whether the tracker keeps the epics' tags and categories too (R4).
  synced?: boolean
}>()
const emit = defineEmits<{ saved: [] }>()
const toast = useToast()

const COLOURS = ['cyan', 'amber', 'indigo', 'emerald', 'rose', 'violet', 'lime', 'sky']
const SWATCH: Record<string, string> = {
  cyan: 'bg-cyan-500',
  amber: 'bg-amber-400',
  indigo: 'bg-indigo-500',
  emerald: 'bg-emerald-500',
  rose: 'bg-rose-500',
  violet: 'bg-violet-500',
  lime: 'bg-lime-400',
  sky: 'bg-sky-500',
}
const colourName = (c: string) => (c[0]?.toUpperCase() ?? '') + c.slice(1)

// A plain copy: the settings come in as a reactive proxy, which structuredClone refuses.
const copy = (s: Settings): Settings => JSON.parse(JSON.stringify(s)) as Settings
const draft = ref<Settings>(copy(props.settings))
watch(open, (now) => {
  if (now) draft.value = copy(props.settings)
})
const CATEGORY_KINDS = [
  { label: 'Labels', value: 'labels' },
  { label: 'Components', value: 'components' },
]
const categoryKind = computed({
  get: () => draft.value.categoriesIn?.kind ?? 'labels',
  set: (kind: string) => {
    draft.value.categoriesIn =
      kind === 'components'
        ? { kind: 'components' }
        : { kind: 'labels', prefix: categoryPrefix.value }
  },
})
const categoryPrefix = computed({
  get: () =>
    draft.value.categoriesIn?.kind === 'labels' ? draft.value.categoriesIn.prefix : 'cat:',
  set: (prefix: string) => {
    draft.value.categoriesIn = { kind: 'labels', prefix }
  },
})
const countedItems = computed(() =>
  draft.value.phaseTypes.map((t) => ({ label: t.name || 'Unnamed', value: t.id })),
)

function addType(): void {
  const used = new Set(draft.value.phaseTypes.map((t) => t.colour))
  draft.value.phaseTypes.push({
    id: crypto.randomUUID().slice(0, 8),
    name: '',
    colour: COLOURS.find((c) => !used.has(c)) ?? 'sky',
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
        ...(props.version === undefined ? {} : { version: props.version }),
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
        actions: [{ label: 'Reload', onClick: () => emit('saved') }],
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
    :ui="{ content: 'sm:max-w-2xl' }"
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
              <UPopover :content="{ align: 'end' }">
                <UButton
                  :aria-label="`Colour of ${t.name || 'the type'}: ${colourName(t.colour)}`"
                  color="neutral"
                  variant="outline"
                  trailing-icon="i-lucide-chevron-down"
                >
                  <span :class="['size-4 rounded-full', SWATCH[t.colour]]" />
                </UButton>
                <template #content="{ close }">
                  <span role="radiogroup" aria-label="Colours" class="grid grid-cols-4 gap-2 p-2">
                    <button
                      v-for="c in COLOURS"
                      :key="c"
                      type="button"
                      role="radio"
                      :aria-checked="t.colour === c"
                      :aria-label="colourName(c)"
                      :title="colourName(c)"
                      :class="[
                        'size-6 rounded-full',
                        SWATCH[c],
                        t.colour === c ? 'ring-2 ring-offset-2 ring-(--ui-text-highlighted)' : '',
                      ]"
                      @click="((t.colour = c), close())"
                    />
                  </span>
                </template>
              </UPopover>
              <UButton
                icon="i-lucide-x"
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
            variant="link"
            size="sm"
            class="mt-1 px-0"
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
        <UFormField
          v-if="synced"
          label="Categories on the tracker"
          description="Where an epic's category is kept on the tracker. Labels start with the prefix, such as cat:CDP. Components take Administer projects on the Jira project to make."
        >
          <div class="flex items-center gap-2">
            <USelect
              v-model="categoryKind"
              :items="CATEGORY_KINDS"
              aria-label="Categories kept in"
              class="w-40"
            />
            <UInput
              v-if="categoryKind === 'labels'"
              v-model="categoryPrefix"
              aria-label="Label prefix"
              placeholder="cat:"
              class="w-32"
            />
          </div>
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
                icon="i-lucide-x"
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
            variant="link"
            size="sm"
            class="mt-1 px-0"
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
