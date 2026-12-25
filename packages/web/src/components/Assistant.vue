<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ApiError, call, messageOf, sendJson } from '../api'

// Who holds the board's assistant and what it is told (D205), for an admin. Its tools are the
// agent's MCP servers and the person's own souzu; never a shell.
const open = defineModel<boolean>('open', { required: true })

interface AssistantResponse {
  version?: number
  agent?: string
  prompt?: string
  defaultPrompt: string
  agents: string[]
}

const loaded = ref<AssistantResponse>()
const agent = ref('')
const prompt = ref('')
const error = ref('')
const saving = ref(false)
const toast = useToast()

const agentItems = computed(() => (loaded.value?.agents ?? []).map((a) => ({ label: a, value: a })))
const isDefault = computed(() => prompt.value === loaded.value?.defaultPrompt)

async function load(): Promise<void> {
  try {
    const res = await call<AssistantResponse>('/api/assistant')
    loaded.value = res
    agent.value = res.agent ?? res.agents[0] ?? ''
    prompt.value = res.prompt ?? res.defaultPrompt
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
  saving.value = true
  try {
    const version = loaded.value?.version
    // The default left as it is stays the default, so a later one reaches it.
    const settings = {
      ...(agent.value === '' ? {} : { agent: agent.value }),
      ...(isDefault.value ? {} : { prompt: prompt.value }),
    }
    await call(
      '/api/assistant',
      sendJson('PUT', { ...(version === undefined ? {} : { version }), settings }),
    )
    toast.add({ title: 'Saved: the next message uses it', color: 'success' })
    open.value = false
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
    title="Assistant"
    :dismissible="false"
    description="The chat at the bottom right of the board. It acts as whoever is talking to it, with their access, and uses MCP tools only: no shell and no files."
    :ui="{ content: 'sm:max-w-3xl', description: 'pe-8' }"
  >
    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" :title="error" />
      <p v-else-if="!loaded" class="flex items-center gap-2 text-sm text-muted">
        <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />
        Loading the settings…
      </p>
      <UAlert
        v-else-if="loaded.agents.length === 0"
        color="warning"
        variant="subtle"
        title="No agent can be the assistant"
        description="It takes an agent on a runner that works without a shell, such as @souzu/claude-cli. Add one on the Agents page."
      />
      <form v-else class="flex flex-col gap-4" @submit.prevent="save">
        <UFormField
          label="Agent"
          description="Its model, sign-in, environment, plugins and MCP servers, as on the Agents page."
        >
          <USelect v-model="agent" :items="agentItems" class="w-full" />
        </UFormField>
        <UFormField label="Prompt" description="What it is told before every conversation.">
          <template #hint>
            <UButton
              label="Use the default"
              color="neutral"
              variant="link"
              size="xs"
              :disabled="isDefault"
              @click="prompt = loaded.defaultPrompt"
            />
          </template>
          <UTextarea v-model="prompt" :rows="10" autoresize :maxrows="20" class="w-full" />
        </UFormField>
      </form>
    </template>
    <template #footer>
      <span class="ms-auto flex gap-2">
        <UButton label="Cancel" color="neutral" variant="ghost" @click="open = false" />
        <UButton
          label="Save"
          :loading="saving"
          :disabled="!loaded || loaded.agents.length === 0"
          @click="save"
        />
      </span>
    </template>
  </UModal>
</template>
