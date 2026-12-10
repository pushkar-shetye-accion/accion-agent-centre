<script setup lang="ts">
const props = defineProps<{
  prompt?: string
  disabled?: boolean
  compact?: boolean
}>()

const emit = defineEmits<{
  pick: [path: string]
}>()

const toast = useToast()
const browsing = ref(false)

async function choose() {
  if (browsing.value || props.disabled) return
  browsing.value = true
  try {
    const res = await $fetch<{ path: string | null }>('/api/utils/pick-folder', {
      method: 'POST',
      body: { prompt: props.prompt || 'Select a folder' },
    })
    if (res.path) emit('pick', res.path)
  } catch (err: unknown) {
    const data = err && typeof err === 'object' && 'data' in err ? (err as { data?: { message?: string } }).data : undefined
    toast.add({ title: data?.message || 'Could not open the folder picker', color: 'error' })
  } finally {
    browsing.value = false
  }
}
</script>

<template>
  <button
    type="button"
    class="folder-pick"
    :class="{ 'folder-pick--compact': compact }"
    :disabled="disabled || browsing"
    title="Choose a folder"
    @click="choose"
  >
    <UIcon :name="browsing ? 'i-lucide-loader-2' : 'i-lucide-folder-open'" class="size-4 shrink-0" :class="{ 'animate-spin': browsing }" />
    <span v-if="!compact">Browse</span>
  </button>
</template>

<style scoped>
.folder-pick {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 38px;
  padding: 0 12px;
  border-radius: 10px;
  border: 1px solid var(--border-subtle);
  background: var(--surface-raised);
  color: var(--text-secondary);
  font-size: 12px;
  font-family: var(--font-sans);
  flex-shrink: 0;
  cursor: pointer;
}
.folder-pick--compact {
  width: 38px;
  padding: 0;
}
.folder-pick:hover:not(:disabled) {
  border-color: var(--border-default);
  color: var(--text-primary);
}
.folder-pick:disabled {
  opacity: 0.5;
  cursor: default;
}
</style>
