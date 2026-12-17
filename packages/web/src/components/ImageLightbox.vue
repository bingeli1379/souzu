<script setup lang="ts">
// An image as large as the window allows over a dimmed page, the way trackers show one: the
// dimmed part or Esc closes it, and the name stays up top with a way out to a tab of its own.
// No zoom-in: while it plays the page's edge is outside the dialog, and a click there is lost.
const image = defineModel<{ src: string; alt: string } | undefined>({ required: true })
</script>

<template>
  <UModal
    :open="image !== undefined"
    :title="image?.alt ?? ''"
    fullscreen
    :transition="false"
    :ui="{ overlay: 'bg-black/60', content: 'bg-transparent shadow-none ring-0' }"
    @update:open="(v) => !v && (image = undefined)"
  >
    <template #content="{ close }">
      <div v-if="image" class="flex h-full flex-col text-white" @click.self="close()">
        <div class="flex items-center gap-2 px-4 py-3" @click.self="close()">
          <span class="min-w-0 flex-1 truncate text-sm font-medium" @click.self="close()">{{
            image.alt
          }}</span>
          <a
            :href="image.src"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open in a new tab"
            class="flex size-8 items-center justify-center rounded-md hover:bg-white/15"
          >
            <UIcon name="i-lucide-external-link" class="size-5" />
          </a>
          <button
            type="button"
            aria-label="Close"
            class="flex size-8 items-center justify-center rounded-md hover:bg-white/15"
            @click="close()"
          >
            <UIcon name="i-lucide-x" class="size-5" />
          </button>
        </div>
        <div
          class="flex min-h-0 flex-1 items-center justify-center px-4 pb-6"
          @click.self="close()"
        >
          <img
            :src="image.src"
            :alt="image.alt"
            class="max-h-full max-w-[90vw] rounded-md object-contain"
          />
        </div>
      </div>
    </template>
  </UModal>
</template>
