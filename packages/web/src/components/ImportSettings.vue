<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { call, messageOf, sendJson } from '../api'
import SettingsParts from './SettingsParts.vue'

// Taking in a settings export (D167): pick the parts, type the secrets it left blank, and the
// engine starts again on them. Each part replaces what is here whole; a board's flow and
// tracker can go into another board (D197).
const open = defineModel<boolean>('open', { required: true })

interface Board {
  id: string
  name: string
}

interface Preview {
  fresh: boolean
  parts: { pick: string; label: string; board?: Board }[]
  missing: { plugin: string; install: string }[]
  secrets: {
    id: string
    pick: string
    label: string
    required: boolean
    kept: boolean
    keptOn?: string[]
  }[]
  targets: { here: Board[]; listed?: Board[] }
}

const fileName = ref('')
const file = ref<unknown>()
const preview = ref<Preview>()
const picks = ref<string[]>([])
const typed = ref<Record<string, string>>({})
// Which board here each board in the file goes into, by id.
const into = ref<Record<string, string>>({})
const reading = ref(false)
const importing = ref(false)
const restarting = ref(false)
const error = ref('')
const input = ref<HTMLInputElement>()
const toast = useToast()

watch(open, (isOpen) => {
  if (!isOpen) return
  fileName.value = ''
  file.value = undefined
  preview.value = undefined
  picks.value = []
  typed.value = {}
  into.value = {}
  error.value = ''
})

const asked = computed(
  () =>
    preview.value?.secrets
      .filter((s) => picks.value.includes(s.pick))
      .map((s) => {
        if (s.keptOn === undefined) return s
        const from = s.pick.slice('tracker@'.length)
        return { ...s, kept: s.keptOn.includes(into.value[from] ?? from) }
      }) ?? [],
)

// Picking Boards replaces this instance's list with the file's, so those are the boards left.
const targets = computed(() => {
  const t = preview.value?.targets
  if (t === undefined) return []
  const boards = picks.value.includes('boards') && t.listed !== undefined ? t.listed : t.here
  return boards.map((b) => ({ label: b.name, value: b.id }))
})

async function choose(event: Event): Promise<void> {
  const picked = (event.target as HTMLInputElement).files?.[0]
  if (picked === undefined) return
  reading.value = true
  error.value = ''
  preview.value = undefined
  try {
    fileName.value = picked.name
    let parsed: unknown
    try {
      parsed = JSON.parse(await picked.text())
    } catch {
      throw new Error(`${picked.name} is not JSON: pick the file Export settings saved`)
    }
    preview.value = await call<Preview>(
      '/api/settings/import/preview',
      sendJson('POST', { file: parsed }),
    )
    file.value = parsed
    picks.value = preview.value.parts.map((p) => p.pick)
    typed.value = {}
    into.value = Object.fromEntries(
      preview.value.parts.flatMap((p) => (p.board === undefined ? [] : [[p.board.id, p.board.id]])),
    )
  } catch (e) {
    error.value = messageOf(e)
  } finally {
    reading.value = false
    // The same file picked again after fixing it still reads.
    if (input.value) input.value.value = ''
  }
}

async function copy(text: string): Promise<void> {
  await navigator.clipboard.writeText(text)
  toast.add({ title: 'Copied', color: 'success' })
}

// Until the engine answers again on what was imported.
async function backUp(): Promise<void> {
  for (;;) {
    await new Promise((r) => setTimeout(r, 500))
    try {
      if ((await fetch('/api/health')).ok) return
    } catch {
      // Down while it restarts.
    }
  }
}

async function run(): Promise<void> {
  importing.value = true
  try {
    const secrets = Object.fromEntries(
      asked.value.map((s) => [s.id, typed.value[s.id] ?? ''] as const).filter(([, v]) => v !== ''),
    )
    await call(
      '/api/settings/import',
      sendJson('POST', { file: file.value, picks: picks.value, secrets, into: into.value }),
    )
    restarting.value = true
    await backUp()
    location.reload()
  } catch (e) {
    toast.add({ title: messageOf(e), color: 'error' })
  } finally {
    importing.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    title="Import settings"
    :dismissible="false"
    description="Each part you pick replaces the one here whole; the old one stays in its history. The engine starts again on them."
    :ui="{ content: 'sm:max-w-2xl', description: 'pe-8' }"
  >
    <template #body>
      <div class="flex flex-col gap-4">
        <p v-if="restarting" class="flex items-center gap-2 text-sm text-muted">
          <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />
          Imported. Starting the engine again…
        </p>
        <template v-else>
          <span class="flex items-center gap-3">
            <UButton
              label="Choose a file"
              icon="i-lucide-file-up"
              color="neutral"
              variant="outline"
              :loading="reading"
              @click="input?.click()"
            />
            <span class="truncate text-sm text-muted">
              {{ fileName || 'The souzu-settings.json Export settings saved' }}
            </span>
            <input
              ref="input"
              type="file"
              accept=".json,application/json"
              class="hidden"
              aria-label="Settings file"
              @change="choose"
            />
          </span>
          <UAlert v-if="error" color="error" variant="subtle" :title="error" />
          <template v-if="preview">
            <UAlert
              v-if="preview.missing.length > 0"
              color="warning"
              variant="subtle"
              title="Install these plugins on this machine first, then choose the file again."
            >
              <template #description>
                <ul class="mt-1 flex flex-col gap-1">
                  <li v-for="m in preview.missing" :key="m.plugin" class="flex items-center gap-2">
                    <code class="text-xs">{{ m.install }}</code>
                    <UButton
                      icon="i-lucide-copy"
                      size="xs"
                      color="neutral"
                      variant="ghost"
                      :aria-label="`Copy ${m.install}`"
                      @click="copy(m.install)"
                    />
                  </li>
                </ul>
              </template>
            </UAlert>
            <SettingsParts v-model="picks" :parts="preview.parts">
              <template #board="{ board }">
                <span class="ms-auto flex items-center gap-2 text-sm text-muted">
                  Into
                  <USelect
                    v-model="into[board.id]"
                    :items="targets"
                    size="sm"
                    class="w-40"
                    :aria-label="`Import ${board.name} into`"
                    :content="{ align: 'end' }"
                  />
                </span>
              </template>
            </SettingsParts>
            <section v-if="asked.length > 0" aria-label="Secrets" class="flex flex-col gap-3">
              <h3 class="font-semibold text-highlighted">Secrets</h3>
              <p class="text-sm text-muted">
                The file carries no secrets. Type the ones these parts need; one left blank keeps
                what this machine has, if anything.
              </p>
              <UFormField
                v-for="s in asked"
                :key="s.id"
                :label="s.label"
                :required="s.required && !s.kept"
                v-bind="s.kept ? { description: 'Blank keeps the one set here.' } : {}"
              >
                <UInput
                  :model-value="typed[s.id] ?? ''"
                  type="password"
                  autocomplete="off"
                  :placeholder="s.kept ? 'Set' : ''"
                  class="w-full"
                  @update:model-value="(v) => (typed[s.id] = String(v ?? ''))"
                />
              </UFormField>
            </section>
          </template>
        </template>
      </div>
    </template>
    <template #footer>
      <span class="ms-auto flex gap-2">
        <UButton
          label="Cancel"
          color="neutral"
          variant="ghost"
          :disabled="importing || restarting"
          @click="open = false"
        />
        <UButton
          label="Import"
          :loading="importing || restarting"
          :disabled="!preview || picks.length === 0"
          @click="run"
        />
      </span>
    </template>
  </UModal>
</template>
