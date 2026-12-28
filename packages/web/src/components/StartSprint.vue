<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { call, messageOf, sendJson } from '../api'
import { dayOf, sprintDates, type Sprint } from '../sprint'
import SprintDates from './SprintDates.vue'

// Starting a sprint asks for its days, offered from today to the Friday of its last week
// whatever was planned (D234). From the board's strip and the Backlog page alike.
const props = defineProps<{ sprint: Sprint }>()
const emit = defineEmits<{ started: [] }>()
const open = defineModel<boolean>('open', { required: true })

const days = ref<{ start: string; end: string }>()
const saving = ref(false)
const toast = useToast()

onMounted(async () => {
  try {
    days.value = await call(`/api/sprints/days?from=${dayOf(new Date().toISOString())}`)
  } catch (e) {
    toast.add({ title: messageOf(e), color: 'error' })
    open.value = false
  }
})

async function start(): Promise<void> {
  if (days.value === undefined) return
  saving.value = true
  try {
    await call(
      `/api/sprints/${encodeURIComponent(props.sprint.id)}/start`,
      sendJson('POST', sprintDates(days.value.start, days.value.end)),
    )
    toast.add({ title: `${props.sprint.name} started: agents work on it now`, color: 'success' })
    open.value = false
    emit('started')
  } catch (e) {
    toast.add({ title: messageOf(e), color: 'error' })
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal v-model:open="open" :title="`Start ${sprint.name}`" :dismissible="false">
    <template #body>
      <UFormField
        label="Days"
        description="From today to the Friday of its last week, or the working day before a holiday. Pick others if you like."
      >
        <SprintDates v-if="days" v-model="days" />
      </UFormField>
    </template>
    <template #footer>
      <span class="ms-auto flex gap-2">
        <UButton label="Cancel" color="neutral" variant="ghost" @click="open = false" />
        <UButton label="Start sprint" :loading="saving" :disabled="!days" @click="start" />
      </span>
    </template>
  </UModal>
</template>
