<script setup lang="ts">
import { solidColour } from '../palette'

// A swatch button that opens the colours to pick from, one round swatch each: a roadmap
// phase type's and a station's (D217).
const colour = defineModel<string>({ required: true })
const props = defineProps<{
  colours: readonly string[]
  // What wears the colour, for a screen reader.
  of: string
}>()

const colourName = (c: string) => (c[0]?.toUpperCase() ?? '') + c.slice(1)
</script>

<template>
  <UPopover :content="{ align: 'end' }">
    <UButton
      :aria-label="`Colour of ${props.of}: ${colourName(colour)}`"
      color="neutral"
      variant="outline"
      trailing-icon="i-lucide-chevron-down"
    >
      <span :class="['size-4 rounded-full', solidColour(colour)]" />
    </UButton>
    <template #content="{ close }">
      <span role="radiogroup" aria-label="Colours" class="grid grid-cols-6 gap-2 p-2">
        <button
          v-for="c in props.colours"
          :key="c"
          type="button"
          role="radio"
          :aria-checked="colour === c"
          :aria-label="colourName(c)"
          :title="colourName(c)"
          :class="[
            'size-6 rounded-full',
            solidColour(c),
            colour === c ? 'ring-2 ring-offset-2 ring-(--ui-text-highlighted)' : '',
          ]"
          @click="((colour = c), close())"
        />
      </span>
    </template>
  </UPopover>
</template>
