<script setup lang="ts">
// A card that has sat in its column as long as the flow allows, or longer (D219). The same
// badge on the card and in its detail.
defineProps<{ days: number; status: string }>()
</script>

<template>
  <!-- Above the card's click overlay, or hovering it would never reach the tooltip. -->
  <UTooltip
    :text="`In ${status} for ${days} working ${days === 1 ? 'day' : 'days'}`"
    :delay-duration="100"
  >
    <UBadge
      :label="`${days}d`"
      icon="i-lucide-snail"
      color="warning"
      variant="outline"
      size="sm"
      class="relative z-10 shrink-0"
    />
  </UTooltip>
</template>
