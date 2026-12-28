<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { call, messageOf, sendJson } from '../api'
import { carriedText, type Sprint } from '../sprint'

// Completing the sprint under way (D201): what is done stays with it, the rest goes where the
// person picks, and agents at work on those stop.
const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{
  sprint: Sprint
  // Refs of the items not done on the board, and of those an agent works on.
  unfinished: string[]
  working: string[]
}>()
const emit = defineEmits<{ completed: [] }>()

const NEW = '_new'
const BACKLOG = '_backlog'
const upcoming = ref<Sprint[]>([])
// What the tracker will call a new one, so the choice says it gets made.
const nextName = ref<string>()
const to = ref(NEW)
const sending = ref(false)
const toast = useToast()

// The board mounts this already open, once a sprint is picked to complete.
watch(
  open,
  async (now) => {
    if (!now) return
    try {
      const { sprints, nextName: name } = await call<{ sprints: Sprint[]; nextName?: string }>(
        '/api/sprints',
      )
      nextName.value = name
      upcoming.value = sprints.filter((s) => s.state === 'future')
      to.value = upcoming.value[0]?.id ?? NEW
    } catch (e) {
      toast.add({ title: messageOf(e), color: 'error' })
    }
  },
  { immediate: true },
)

const places = computed(() => [
  ...upcoming.value.map((s) => ({ label: s.name, value: s.id })),
  { label: nextName.value ? `${nextName.value} (new)` : 'A new sprint', value: NEW },
  { label: 'The backlog', value: BACKLOG },
])
const stopping = computed(() => props.working.filter((r) => props.unfinished.includes(r)))

async function complete(): Promise<void> {
  sending.value = true
  try {
    const body =
      to.value === NEW
        ? { to: 'new' }
        : to.value === BACKLOG
          ? { to: 'backlog' }
          : { to: 'sprint', sprint: to.value }
    const result = await call<{ moved: string[]; into?: string }>(
      `/api/sprints/${encodeURIComponent(props.sprint.id)}/complete`,
      sendJson('POST', body),
    )
    toast.add({
      title: `${props.sprint.name} is complete`,
      description: carriedText(result),
      color: 'success',
    })
    open.value = false
    emit('completed')
  } catch (e) {
    toast.add({ title: messageOf(e), color: 'error' })
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <UModal v-model:open="open" :title="`Complete ${sprint.name}`" :dismissible="false">
    <template #body>
      <div class="flex flex-col gap-4">
        <p class="text-sm">
          The items in done stay with the sprint.
          <template v-if="unfinished.length === 0">Everything else is done too.</template>
          <template v-else>
            {{ unfinished.length }} {{ unfinished.length === 1 ? 'item is' : 'items are' }} not done
            yet.
          </template>
        </p>
        <UFormField v-if="unfinished.length > 0" label="Move the unfinished items to">
          <USelect v-model="to" :items="places" class="w-full" />
        </UFormField>
        <UAlert
          v-if="stopping.length > 0"
          color="warning"
          variant="subtle"
          :title="`Agents at work on ${stopping.join(', ')} stop: those items leave the board.`"
        />
      </div>
    </template>
    <template #footer>
      <span class="ms-auto flex gap-2">
        <UButton label="Cancel" color="neutral" variant="ghost" @click="open = false" />
        <UButton label="Complete sprint" :loading="sending" @click="complete" />
      </span>
    </template>
  </UModal>
</template>
