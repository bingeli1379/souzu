<script setup lang="ts">
import { ref } from 'vue'
import type { Comment } from '../api'
import type { faceByName } from '../person'
import { authorOf, SPEAKER } from '../speaker'

// One comment of an item or a task, newest first in their Comments: who wrote it, its kind,
// when, and for one's own a delete that asks once.
defineProps<{
  comment: Comment & { html: string; face?: ReturnType<typeof faceByName> | undefined }
  deleting: boolean
}>()
const emit = defineEmits<{ remove: [id: string] }>()
const confirming = ref(false)
</script>

<template>
  <article
    :aria-label="`Comment by ${authorOf(comment)}`"
    class="rounded-md border p-3"
    :class="SPEAKER[comment.author].card"
  >
    <p class="mb-2 flex items-center gap-2 text-xs text-muted">
      <UAvatar v-if="comment.face" v-bind="comment.face" size="3xs" class="shrink-0" />
      <UIcon v-else :name="SPEAKER[comment.author].icon" class="size-4 shrink-0" />
      <span class="text-sm font-semibold text-highlighted">{{ authorOf(comment) }}</span>
      <UBadge v-if="comment.kind !== 'note'" :label="comment.kind" size="sm" variant="subtle" />
      <time :datetime="comment.createdAt">{{ new Date(comment.createdAt).toLocaleString() }}</time>
      <span v-if="comment.mine" class="ms-auto flex gap-1">
        <template v-if="confirming">
          <UButton
            label="Delete"
            color="error"
            size="xs"
            :loading="deleting"
            @click="emit('remove', comment.id)"
          />
          <UButton
            label="Keep"
            color="neutral"
            variant="ghost"
            size="xs"
            @click="confirming = false"
          />
        </template>
        <UButton
          v-else
          icon="i-lucide-trash-2"
          color="neutral"
          variant="ghost"
          size="xs"
          aria-label="Delete comment"
          @click="confirming = true"
        />
      </span>
    </p>
    <!-- eslint-disable-next-line vue/no-v-html -- markdown-it with html disabled -->
    <div class="markdown" v-html="comment.html" />
  </article>
</template>
