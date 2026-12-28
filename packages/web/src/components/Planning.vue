<script setup lang="ts">
import { parseSteps, stepsText, type EstimateScale } from '@souzu/core'
import { computed, ref, watch } from 'vue'
import { ApiError, call, messageOf, sendJson } from '../api'

// How this board plans its items, for an admin (D237): sprints, estimates, acceptance criteria.
// Where the items live is the Tracker page's.
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ saved: [] }>()

interface PlanningView {
  version?: number
  sprintWeeks?: number
  estimates?: EstimateScale
  acceptanceCriteria?: true
  // Whether these are souzu's to keep: not where the tracker has its own, as Jira does.
  localSprints: boolean
  localCriteria: boolean
  // Off on a Jira board with estimation turned off.
  takesEstimates: boolean
}

// How long a sprint runs; off runs none and the board shows what is put on it (D201).
const NO_SPRINTS = 'off'
const SPRINT_LENGTHS = [
  { label: 'No sprints, a backlog only', value: NO_SPRINTS },
  ...[1, 2, 3, 4].map((n) => ({ label: `${n} ${n === 1 ? 'week' : 'weeks'}`, value: String(n) })),
]
// How items are estimated (D236): one of the scales there are, or one typed.
const OWN_SCALE = 'own'
const SCALES = [
  { label: '1, 2, 3, 5, 8, 13', value: 'points' },
  { label: 'XS, S, M, L, XL', value: 'sizes' },
  { label: 'A scale of your own', value: OWN_SCALE },
  { label: 'No estimates', value: 'off' },
]

const loaded = ref<PlanningView>()
const sprintWeeks = ref(NO_SPRINTS)
const scale = ref('points')
const ownScale = ref('')
const criteria = ref(false)
const error = ref('')
const saving = ref(false)
const toast = useToast()
const scaleWrong = computed(() => {
  if (scale.value !== OWN_SCALE || ownScale.value.trim() === '') return undefined
  const steps = parseSteps(ownScale.value)
  return typeof steps === 'string' ? steps : undefined
})

async function load(): Promise<void> {
  try {
    const res = await call<PlanningView>('/api/planning')
    loaded.value = res
    sprintWeeks.value = res.sprintWeeks === undefined ? NO_SPRINTS : String(res.sprintWeeks)
    const kept = res.estimates ?? 'points'
    scale.value = typeof kept === 'string' ? kept : OWN_SCALE
    ownScale.value = typeof kept === 'string' ? '' : stepsText(kept)
    criteria.value = res.acceptanceCriteria === true
    error.value = ''
  } catch (e) {
    error.value = messageOf(e)
  }
}
watch(open, (isOpen) => {
  if (!isOpen) return
  loaded.value = undefined
  error.value = ''
  void load()
})

async function save(): Promise<void> {
  const now = loaded.value
  if (now === undefined) return
  saving.value = true
  try {
    await call(
      '/api/planning',
      sendJson('PUT', {
        ...(now.version === undefined ? {} : { version: now.version }),
        ...(now.localSprints
          ? { sprintWeeks: sprintWeeks.value === NO_SPRINTS ? null : Number(sprintWeeks.value) }
          : {}),
        ...(now.localCriteria ? { acceptanceCriteria: criteria.value } : {}),
        estimates: scale.value === OWN_SCALE ? ownScale.value : scale.value,
      }),
    )
    toast.add({ title: 'Saved: the board follows it at once', color: 'success' })
    open.value = false
    emit('saved')
  } catch (e) {
    if (e instanceof ApiError && e.status === 409)
      toast.add({
        title: 'Someone else saved these settings meanwhile',
        description: 'Reload to see theirs; what you changed here is not kept.',
        color: 'error',
        actions: [{ label: 'Reload', onClick: () => void load() }],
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
    title="Planning"
    :dismissible="false"
    description="How this board plans its work. Your cards stay where they are whatever you change."
    :ui="{ content: 'sm:max-w-2xl', description: 'pe-8' }"
  >
    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" :title="error" />
      <p v-else-if="!loaded" class="flex items-center gap-2 text-sm text-muted">
        <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />
        Loading the settings…
      </p>
      <form v-else class="flex flex-col gap-6" @submit.prevent="save">
        <UFormField
          v-if="loaded.localSprints"
          label="Sprints"
          description="With sprints, the board shows the one under way. Without them, it shows what you put on it. The rest waits in the backlog."
        >
          <USelect v-model="sprintWeeks" :items="SPRINT_LENGTHS" class="w-full" />
        </UFormField>
        <UFormField
          label="Estimates"
          :description="
            loaded.takesEstimates || scale === 'off'
              ? 'How big an item is. Kept in points, so you can switch later: XS to XL are 1, 2, 3, 5 and 8.'
              : 'Nothing shows yet: estimation is off for this board in Jira. Turn it on there first.'
          "
        >
          <USelect v-model="scale" :items="SCALES" class="w-full" />
        </UFormField>
        <UFormField
          v-if="scale === OWN_SCALE"
          label="Steps"
          description="Numbers, or names with their points."
          :error="scaleWrong ?? false"
        >
          <UInput v-model="ownScale" placeholder="S=1, M=3, L=8" class="w-full" />
        </UFormField>
        <USwitch
          v-if="loaded.localCriteria"
          v-model="criteria"
          label="Acceptance criteria"
          description="Gives each item a field for them above its description. Agents read it too. Turning it off only hides them."
        />
      </form>
    </template>
    <template #footer>
      <span class="ms-auto flex gap-2">
        <UButton label="Cancel" color="neutral" variant="ghost" @click="open = false" />
        <UButton label="Save" :loading="saving" :disabled="!loaded" @click="save" />
      </span>
    </template>
  </UModal>
</template>
