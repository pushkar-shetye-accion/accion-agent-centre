<script setup lang="ts">
const open = useState('shortcut-help-open', () => false)
const mod = ref('Ctrl')

onMounted(() => {
  const platform = navigator.platform?.toLowerCase() || ''
  const ua = navigator.userAgent?.toLowerCase() || ''
  mod.value = platform.includes('mac') || ua.includes('mac') ? '⌘' : 'Ctrl'
})

const groups = computed(() => [
  {
    title: 'Navigate',
    items: [
      { keys: [mod.value, 'K'], label: 'Search and jump' },
      { keys: [mod.value, 'B'], label: 'Show or hide the link row' },
      { keys: [mod.value, '/'], label: 'Show these shortcuts' },
    ],
  },
  {
    title: 'Work',
    items: [
      { keys: [mod.value, 'J'], label: 'Open the assistant panel' },
      { keys: [mod.value, 'S'], label: 'Save raw settings JSON' },
    ],
  },
])
</script>

<template>
  <UModal v-model:open="open" title="Keyboard shortcuts">
    <template #content>
      <div class="p-5 space-y-5" style="background: var(--surface-overlay);">
        <div>
          <div class="text-[15px] font-semibold" style="font-family: var(--font-display); color: var(--text-primary);">Keyboard shortcuts</div>
          <p class="text-[12px] mt-1" style="color: var(--text-secondary);">The same keys will work in the desktop window.</p>
        </div>
        <div v-for="group in groups" :key="group.title" class="space-y-2">
          <div class="text-[10px] font-semibold tracking-[0.08em] uppercase" style="color: var(--text-disabled);">{{ group.title }}</div>
          <div
            v-for="item in group.items"
            :key="item.label"
            class="flex items-center justify-between gap-4 py-1.5"
          >
            <span class="text-[13px]" style="color: var(--text-primary);">{{ item.label }}</span>
            <span class="flex items-center gap-1">
              <kbd
                v-for="key in item.keys"
                :key="key"
                class="font-mono text-[10px] px-1.5 py-0.5 rounded"
                style="background: var(--badge-subtle-bg); color: var(--text-secondary); border: 1px solid var(--border-subtle);"
              >{{ key }}</kbd>
            </span>
          </div>
        </div>
      </div>
    </template>
  </UModal>
</template>
