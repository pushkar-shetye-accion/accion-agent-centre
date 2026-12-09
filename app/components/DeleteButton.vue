<script setup lang="ts">
const props = defineProps<{
  label: string
  kind: string
  action: () => Promise<void>
  confirmLabel?: string
  detail?: string
}>()

const open = ref(false)
const busy = ref(false)
const toast = useToast()

const verb = computed(() => props.confirmLabel || 'Delete')
const sentence = computed(() => props.detail || 'will be removed. This cannot be undone.')

function pastTense() {
  const word = verb.value.toLowerCase()
  if (word === 'uninstall') return 'uninstalled'
  if (word === 'remove') return 'removed'
  return 'deleted'
}

async function confirm() {
  if (busy.value) return
  busy.value = true
  try {
    await props.action()
    toast.add({ title: `${props.label} ${pastTense()}`, color: 'success' })
    open.value = false
  } catch (e: any) {
    toast.add({
      title: `Could not ${verb.value.toLowerCase()} ${props.kind}`,
      description: e?.data?.message || e?.message,
      color: 'error',
    })
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <button
    type="button"
    class="delete-hit"
    :aria-label="`${verb} ${label}`"
    :title="`${verb} ${kind}`"
    @click.stop.prevent="open = true"
    @mousedown.stop
    @keydown.stop
  >
    <UIcon name="i-lucide-trash-2" class="size-3.5" />
  </button>

  <UModal v-if="open" v-model:open="open">
    <template #content>
      <div class="space-y-4 bg-overlay p-6" @click.stop>
        <h3 class="text-page-title">{{ verb }} {{ kind }}</h3>
        <p class="text-[13px] leading-relaxed" style="color: var(--text-secondary);">
          <strong>{{ label }}</strong><span>{{ ' ' + sentence }}</span>
        </p>
        <div class="flex justify-end gap-2">
          <UButton label="Cancel" variant="ghost" color="neutral" size="sm" :disabled="busy" @click="open = false" />
          <UButton :label="verb" color="error" size="sm" :loading="busy" @click="confirm" />
        </div>
      </div>
    </template>
  </UModal>
</template>

<style scoped>
.delete-hit {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  color: var(--text-meta);
  flex-shrink: 0;
}

.delete-hit:hover,
.delete-hit:focus-visible {
  color: var(--error);
  background: color-mix(in srgb, var(--error) 12%, transparent);
}
</style>
