<script setup lang="ts">
import { ref, watch } from 'vue'
import { call, messageOf } from '../api'
import SettingsParts from './SettingsParts.vue'

// Saving a settings export (D167, D196): every part picked to begin with, the file carries the
// ones still picked.
const open = defineModel<boolean>('open', { required: true })

type Part = { pick: string; label: string; board?: { id: string; name: string } }

const parts = ref<Part[]>()
const picks = ref<string[]>([])
const saving = ref(false)
const error = ref('')
const toast = useToast()

watch(open, async (isOpen) => {
  if (!isOpen) return
  parts.value = undefined
  error.value = ''
  try {
    parts.value = (await call<{ parts: Part[] }>('/api/settings/export/parts')).parts
    picks.value = parts.value.map((p) => p.pick)
  } catch (e) {
    error.value = messageOf(e)
  }
})

async function save(): Promise<void> {
  saving.value = true
  try {
    const query = new URLSearchParams(picks.value.map((p) => ['pick', p]))
    const file = await call<unknown>(`/api/settings/export?${query}`)
    const link = document.createElement('a')
    link.href = URL.createObjectURL(
      new Blob([`${JSON.stringify(file, null, 2)}\n`], { type: 'application/json' }),
    )
    link.download = 'souzu-settings.json'
    link.click()
    URL.revokeObjectURL(link.href)
    open.value = false
  } catch (e) {
    toast.add({ title: messageOf(e), color: 'error' })
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    title="Export settings"
    description="The file carries the parts you pick, with every secret left blank."
    :ui="{ content: 'sm:max-w-2xl', description: 'pe-8' }"
  >
    <template #body>
      <div class="flex flex-col gap-4">
        <UAlert v-if="error" color="error" variant="subtle" :title="error" />
        <SettingsParts v-if="parts" v-model="picks" :parts="parts" />
      </div>
    </template>
    <template #footer>
      <span class="ms-auto flex gap-2">
        <UButton label="Cancel" color="neutral" variant="ghost" @click="open = false" />
        <UButton
          label="Download"
          icon="i-lucide-download"
          :loading="saving"
          :disabled="!parts || picks.length === 0"
          @click="save"
        />
      </span>
    </template>
  </UModal>
</template>
