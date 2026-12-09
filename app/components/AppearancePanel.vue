<script setup lang="ts">
const { accent, density, colorMode } = useAppearance()

const themes = [
  { id: 'light', label: 'Light', icon: 'i-lucide-sun' },
  { id: 'dark', label: 'Dark', icon: 'i-lucide-moon' },
  { id: 'system', label: 'System', icon: 'i-lucide-monitor' },
] as const

const densities = [
  { id: 'comfortable', label: 'Comfortable' },
  { id: 'compact', label: 'Compact' },
] as const
</script>

<template>
  <div class="space-y-4">
    <div>
      <div class="text-[10px] font-semibold tracking-[0.08em] uppercase mb-2" style="color: var(--text-disabled);">Theme</div>
      <div class="grid grid-cols-3 gap-1.5">
        <button
          v-for="theme in themes"
          :key="theme.id"
          type="button"
          class="flex flex-col items-center gap-1 rounded-lg px-2 py-2 text-[11px] focus-ring"
          :style="{
            color: colorMode.preference === theme.id ? 'var(--text-primary)' : 'var(--text-tertiary)',
            background: colorMode.preference === theme.id ? 'var(--accent-muted)' : 'var(--surface-inset)',
            border: colorMode.preference === theme.id ? '1px solid color-mix(in srgb, var(--accent) 35%, transparent)' : '1px solid transparent',
          }"
          @click="colorMode.preference = theme.id"
        >
          <UIcon :name="theme.icon" class="size-3.5" />
          {{ theme.label }}
        </button>
      </div>
    </div>

    <div>
      <div class="text-[10px] font-semibold tracking-[0.08em] uppercase mb-2" style="color: var(--text-disabled);">Density</div>
      <div class="grid grid-cols-2 gap-1.5">
        <button
          v-for="option in densities"
          :key="option.id"
          type="button"
          class="rounded-lg px-2 py-1.5 text-[12px] focus-ring"
          :style="{
            color: density === option.id ? 'var(--text-primary)' : 'var(--text-tertiary)',
            background: density === option.id ? 'var(--accent-muted)' : 'var(--surface-inset)',
            border: density === option.id ? '1px solid color-mix(in srgb, var(--accent) 35%, transparent)' : '1px solid transparent',
          }"
          @click="density = option.id"
        >
          {{ option.label }}
        </button>
      </div>
    </div>

    <div>
      <div class="text-[10px] font-semibold tracking-[0.08em] uppercase mb-2" style="color: var(--text-disabled);">Accent</div>
      <div class="flex items-center gap-2">
        <button
          v-for="option in ACCENT_OPTIONS"
          :key="option.id"
          type="button"
          class="size-7 rounded-full focus-ring"
          :title="option.label"
          :style="{
            background: option.swatch,
            boxShadow: accent === option.id ? '0 0 0 2px var(--surface-raised), 0 0 0 4px ' + option.swatch : 'none',
          }"
          @click="accent = option.id"
        />
      </div>
    </div>
  </div>
</template>
