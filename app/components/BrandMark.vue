<script setup lang="ts">
withDefaults(defineProps<{ size?: number }>(), { size: 28 })
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 32 32"
    fill="none"
    aria-hidden="true"
    class="shrink-0"
  >
    <rect width="32" height="32" rx="8" fill="var(--accent)" />
    <path
      d="M9.2 23.5L16 8.5L22.8 23.5"
      stroke="#fff"
      stroke-width="2.4"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
    <path d="M12.2 17.6H19.8" stroke="#fff" stroke-width="2.4" stroke-linecap="round" />
  </svg>
</template>
