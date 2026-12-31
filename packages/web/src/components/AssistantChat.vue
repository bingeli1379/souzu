<script setup lang="ts">
import { nextTick, onUnmounted, ref, useTemplateRef, watch } from 'vue'
import { call, currentBoard, messageOf, sendJson, toolOf } from '../api'
import { renderMarkdown } from '../markdown'

// The board's assistant (D205): a button at the bottom right opens a chat beside the board,
// which can fill the window. The conversation is the person's own, kept by the engine.
// A call the assistant waits on the person for (D213): settings, deleting, and every change
// in a turn that read the web.
interface ChatAsk {
  id: string
  tool: string
  input: unknown
  answer?: 'confirm' | 'decline'
}
interface ChatMessage {
  from: 'person' | 'assistant'
  text: string
  tools?: string[]
  asks?: ChatAsk[]
  error?: boolean
}
interface ChatView {
  messages: ChatMessage[]
  busy: boolean
  unavailable?: string
}
type ChatUpdate =
  | { type: 'tool'; name: string }
  | { type: 'text'; text: string }
  | { type: 'ask'; ask: ChatAsk }
  | { type: 'answer'; id: string; answer: 'confirm' | 'decline' }
  | { type: 'done'; error?: string }

const open = ref(false)
const full = ref(false)
const messages = ref<ChatMessage[]>([])
const busy = ref(false)
const unavailable = ref<string>()
const draft = ref('')
const loaded = ref(false)
const toast = useToast()
const list = useTemplateRef('list')

// A turn sent from here, told of on its own stream.
let streaming = false
async function load(again = false): Promise<void> {
  try {
    const view = await call<ChatView>('/api/assistant/chat')
    if (streaming) return
    messages.value = view.messages
    busy.value = view.busy
    unavailable.value = view.unavailable
    loaded.value = true
  } catch (e) {
    // Asked again in a moment: not a toast every time while the engine is away.
    if (!again) toast.add({ title: messageOf(e), color: 'error' })
  }
}

// What send waits for: a message sent before the conversation is read would be wiped by it.
let loading: Promise<void> | undefined
watch(open, (isOpen) => {
  if (isOpen && !loaded.value) loading ??= load().finally(() => (loading = undefined))
})
// A turn begun on another page, or before this one was loaded again, has no stream here: the
// conversation is read again until it is over.
const FOLLOW_MS = 2000
const following = setInterval(() => {
  if (!open.value || !busy.value || streaming) return
  loading ??= load(true).finally(() => (loading = undefined))
}, FOLLOW_MS)
onUnmounted(() => clearInterval(following))

const toBottom = async (): Promise<void> => {
  await nextTick()
  list.value?.scrollTo({ top: list.value.scrollHeight })
}
watch(
  () => [
    messages.value.length,
    messages.value.at(-1)?.text,
    messages.value.at(-1)?.asks?.length,
    open.value,
    full.value,
  ],
  toBottom,
)

// The answer arrives back on the turn's stream, which marks the card.
const answering = ref<string>()
async function answer(ask: ChatAsk, confirm: boolean): Promise<void> {
  answering.value = ask.id
  try {
    await call('/api/assistant/chat/answer', sendJson('POST', { id: ask.id, confirm }))
  } catch (e) {
    toast.add({ title: messageOf(e), color: 'error' })
  } finally {
    answering.value = undefined
  }
}

const shownInput = (input: unknown): string => JSON.stringify(input, null, 2)

async function send(): Promise<void> {
  const message = draft.value.trim()
  if (message === '' || busy.value) return
  await loading
  // Read meanwhile: the conversation may be answering already, or a second Enter got here first.
  if (busy.value) return
  busy.value = true
  streaming = true
  draft.value = ''
  messages.value.push({ from: 'person', text: message })
  const reply: ChatMessage = { from: 'assistant', text: '', tools: [] }
  messages.value.push(reply)
  // The array's own copy, so what arrives shows.
  const shown = messages.value[messages.value.length - 1] as ChatMessage
  try {
    const res = await fetch(
      '/api/assistant/chat',
      sendJson('POST', { board: currentBoard(), message }),
    )
    if (!res.ok || res.body === null) {
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      throw new Error(data.error ?? `HTTP ${res.status}`)
    }
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
    let buffered = ''
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      buffered += value
      const events = buffered.split('\n\n')
      buffered = events.pop() ?? ''
      for (const event of events) {
        const data = event
          .split('\n')
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5).trimStart())
          .join('\n')
        if (data === '') continue
        const u = JSON.parse(data) as ChatUpdate
        if (u.type === 'tool') shown.tools?.push(u.name)
        if (u.type === 'ask') (shown.asks ??= []).push(u.ask)
        if (u.type === 'answer') {
          const ask = shown.asks?.find((a) => a.id === u.id)
          if (ask !== undefined) ask.answer = u.answer
        }
        if (u.type === 'text')
          shown.text = shown.text === '' ? u.text : `${shown.text}\n\n${u.text}`
        if (u.type === 'done' && u.error !== undefined) {
          shown.error = true
          shown.text = shown.text === '' ? u.error : `${shown.text}\n\n${u.error}`
        }
      }
    }
  } catch (e) {
    shown.error = true
    shown.text = messageOf(e)
  } finally {
    streaming = false
    busy.value = false
  }
}

function onKey(e: KeyboardEvent): void {
  // Enter sends, Shift+Enter is a new line; not while a word is still being composed (IME).
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return
  e.preventDefault()
  void send()
}

async function startOver(): Promise<void> {
  try {
    await call('/api/assistant/chat', { method: 'DELETE' })
    messages.value = []
    busy.value = false
  } catch (e) {
    toast.add({ title: messageOf(e), color: 'error' })
  }
}
</script>

<template>
  <UButton
    v-if="!(open && full)"
    :icon="open ? 'i-lucide-x' : 'i-lucide-sparkles'"
    :aria-label="open ? 'Close the assistant' : 'Open the assistant'"
    :aria-expanded="open"
    size="xl"
    class="fixed right-4 bottom-4 z-40 size-12 justify-center rounded-full shadow-lg"
    @click="open = !open"
  />
  <section
    v-if="open"
    role="dialog"
    aria-label="Assistant"
    class="fixed z-40 flex flex-col overflow-hidden border border-default bg-default shadow-xl"
    :class="
      full
        ? 'inset-0'
        : 'max-sm:inset-0 sm:right-4 sm:bottom-20 sm:h-[min(640px,calc(100vh-7rem))] sm:w-[420px] sm:rounded-xl'
    "
  >
    <header class="flex items-center gap-1 border-b border-default px-3 py-2">
      <UIcon name="i-lucide-sparkles" class="size-4 text-primary" />
      <span class="me-auto font-semibold">Assistant</span>
      <UButton
        icon="i-lucide-square-pen"
        aria-label="New chat"
        color="neutral"
        variant="ghost"
        size="sm"
        :disabled="messages.length === 0"
        @click="startOver"
      />
      <UButton
        :icon="full ? 'i-lucide-minimize-2' : 'i-lucide-maximize-2'"
        :aria-label="full ? 'Shrink' : 'Fill the window'"
        color="neutral"
        variant="ghost"
        size="sm"
        class="max-sm:hidden"
        @click="full = !full"
      />
      <UButton
        icon="i-lucide-x"
        aria-label="Close"
        color="neutral"
        variant="ghost"
        size="sm"
        :class="full ? '' : 'sm:hidden'"
        @click="((open = false), (full = false))"
      />
    </header>
    <div ref="list" class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
      <div :class="full ? 'mx-auto flex w-full max-w-3xl flex-col gap-3' : 'contents'">
        <UAlert v-if="unavailable" color="warning" variant="subtle" :title="unavailable" />
        <p v-else-if="loaded && messages.length === 0" class="text-sm text-muted">
          Ask about the board: what waits for you, why an item failed, what an agent did. It can
          change things too, as you, once you ask it to; settings and deletions wait for you to
          confirm them here.
        </p>
        <template v-for="(m, i) in messages" :key="i">
          <p
            v-if="m.from === 'person'"
            class="ms-auto max-w-[85%] rounded-lg bg-primary/10 px-3 py-2 text-sm whitespace-pre-wrap"
          >
            {{ m.text }}
          </p>
          <div v-else class="flex max-w-full flex-col gap-1.5" :aria-label="`Reply ${i}`">
            <div v-if="m.tools && m.tools.length > 0" class="flex flex-wrap gap-1">
              <UBadge
                v-for="(t, j) in m.tools"
                :key="j"
                :label="toolOf(t).name"
                icon="i-lucide-wrench"
                color="neutral"
                variant="subtle"
                size="sm"
              />
            </div>
            <div
              v-for="ask in m.asks ?? []"
              :key="ask.id"
              class="flex flex-col gap-2 rounded-lg border px-3 py-2 text-sm"
              :class="ask.answer === undefined ? 'border-warning' : 'border-default'"
              :aria-label="`Confirm ${ask.tool}`"
            >
              <p class="flex items-center gap-1.5 font-medium">
                <UIcon name="i-lucide-hand" class="size-4 text-warning" />
                <span class="me-auto font-mono">{{ ask.tool }}</span>
                <UBadge
                  v-if="ask.answer !== undefined"
                  :label="ask.answer === 'confirm' ? 'Confirmed' : 'Declined'"
                  :color="ask.answer === 'confirm' ? 'success' : 'neutral'"
                  variant="subtle"
                  size="sm"
                />
              </p>
              <pre
                class="max-h-60 overflow-auto rounded bg-elevated p-2 text-xs whitespace-pre-wrap"
                >{{ shownInput(ask.input) }}</pre>
              <div
                v-if="ask.answer === undefined && busy && i === messages.length - 1"
                class="flex justify-end gap-2"
              >
                <UButton
                  label="Decline"
                  color="neutral"
                  variant="outline"
                  size="sm"
                  :disabled="answering !== undefined"
                  @click="answer(ask, false)"
                />
                <UButton
                  label="Confirm"
                  icon="i-lucide-check"
                  size="sm"
                  :loading="answering === ask.id"
                  :disabled="answering !== undefined"
                  @click="answer(ask, true)"
                />
              </div>
            </div>
            <!-- eslint-disable-next-line vue/no-v-html -- markdown-it with html disabled -->
            <div
              v-if="m.text"
              class="markdown text-sm"
              :class="m.error ? 'text-error' : ''"
              v-html="renderMarkdown(m.text, '')"
            />
            <p
              v-else-if="
                busy && i === messages.length - 1 && !m.asks?.some((a) => a.answer === undefined)
              "
              class="flex items-center gap-2 text-sm text-muted"
            >
              <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />
              Thinking…
            </p>
          </div>
        </template>
      </div>
    </div>
    <form
      class="flex items-end gap-2 border-t border-default p-3"
      @keydown="onKey"
      :class="full ? 'mx-auto w-full max-w-3xl' : ''"
      @submit.prevent="send"
    >
      <UTextarea
        v-model="draft"
        placeholder="Ask the assistant"
        aria-label="Message"
        :rows="1"
        autoresize
        :maxrows="6"
        :disabled="unavailable !== undefined"
        class="flex-1"
      />
      <UButton
        type="submit"
        icon="i-lucide-send-horizontal"
        aria-label="Send"
        :loading="busy"
        :disabled="draft.trim() === '' || unavailable !== undefined"
      />
    </form>
  </section>
</template>
