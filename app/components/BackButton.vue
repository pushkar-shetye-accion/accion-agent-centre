<script setup lang="ts">
defineProps<{
  to?: string
  label?: string
}>()
</script>

<template>
  <NuxtLink
    v-if="to"
    :to="to"
    class="inline-flex size-8 items-center justify-center rounded-lg hover-bg focus-ring shrink-0"
    :aria-label="label || 'Back'"
    :title="label || 'Back'"
  >
    <UIcon name="i-lucide-arrow-left" class="size-4" style="color: var(--text-secondary);" />
  </NuxtLink>
  <button
    v-else
    type="button"
    class="inline-flex size-8 items-center justify-center rounded-lg hover-bg focus-ring shrink-0"
    :aria-label="label || 'Back'"
    :title="label || 'Back'"
  >
    <UIcon name="i-lucide-arrow-left" class="size-4" style="color: var(--text-secondary);" />
  </button>
</template>
