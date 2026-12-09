<script setup lang="ts">
const props = defineProps<{
  label: string
  kind: string
  action: (next: string) => Promise<void>
  detail?: string
  appearance?: 'icon' | 'label'
}>()

const open = ref(false)
const busy = ref(false)
const next = ref('')
const field = ref<HTMLInputElement | null>(null)
const toast = useToast()

const value = computed(() => next.value.trim())
const blocked = computed(() => /[/\\]/.test(value.value) || value.value === '.' || value.value === '..')
const unchanged = computed(() => value.value === props.label.trim())
const invalid = computed(() => !value.value || unchanged.value || blocked.value)

watch(open, async (isOpen) => {
  if (!isOpen) return
  next.value = props.label
  await nextTick()
  field.value?.focus()
  field.value?.select()
})

function show() {
  next.value = props.label
  open.value = true
}

async function confirm() {
  if (busy.value || invalid.value) return
  busy.value = true
  const renamed = value.value
  try {
    await props.action(renamed)
    toast.add({ title: `Renamed to ${renamed}`, color: 'success' })
    open.value = false
  } catch (e: any) {
    toast.add({
      title: `Could not rename ${props.kind}`,
      description: e?.data?.message || e?.data?.statusMessage || e?.statusMessage || e?.message,
      color: 'error',
    })
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <UButton
    v-if="appearance === 'label'"
    label="Rename"
    icon="i-lucide-pencil"
    size="sm"
    variant="ghost"
    color="neutral"
    @click.stop.prevent="show"
  />
  <button
    v-else
    type="button"
    class="rename-hit"
    :aria-label="`Rename ${label}`"
    :title="`Rename ${kind}`"
    @click.stop.prevent="show"
    @mousedown.stop
    @keydown.stop
  >
    <UIcon name="i-lucide-pencil" class="size-3.5" />
  </button>

  <UModal v-if="open" v-model:open="open">
    <template #content>
      <form class="space-y-4 bg-overlay p-6" @click.stop @submit.prevent="confirm">
        <h3 class="text-page-title">Rename {{ kind }}</h3>
        <p class="text-[13px] leading-relaxed" style="color: var(--text-secondary);">
          <strong>{{ label }}</strong><span> will keep its contents under the new name.</span>
        </p>
        <input
          ref="field"
          v-model="next"
          class="field-input w-full text-[13px]"
          :disabled="busy"
          autocomplete="off"
          spellcheck="false"
        />
        <p v-if="blocked" class="text-[12px]" style="color: var(--error);">
          Names cannot contain slashes.
        </p>
        <p v-else-if="detail" class="text-[12px] leading-relaxed" style="color: var(--text-meta);">
          {{ detail }}
        </p>
        <div class="flex justify-end gap-2">
          <UButton label="Cancel" variant="ghost" color="neutral" size="sm" :disabled="busy" @click="open = false" />
          <UButton type="submit" label="Rename" size="sm" :loading="busy" :disabled="invalid" />
        </div>
      </form>
    </template>
  </UModal>
</template>

<style scoped>
.rename-hit {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  color: var(--text-meta);
  flex-shrink: 0;
}

.rename-hit:hover,
.rename-hit:focus-visible {
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 12%, transparent);
}
</style>
