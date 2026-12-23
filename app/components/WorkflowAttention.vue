<script setup lang="ts">
import type { WorkflowRunSummary } from '~/types'
import { runNeedsAttention } from '~/utils/workflowOps'

const props = withDefaults(defineProps<{
  runs: WorkflowRunSummary[]
  compact?: boolean
}>(), {
  compact: false,
})

const attentionRuns = computed(() => props.runs.filter(runNeedsAttention).slice(0, props.compact ? 4 : 8))

function reason(run: WorkflowRunSummary) {
  if (run.status === 'paused') return 'Waiting for a person'
  if (run.status === 'failed') return 'Failed and needs a retry'
  if (run.status === 'running') return 'Still marked running'
  return run.status
}
</script>

<template>
  <section
    v-if="attentionRuns.length"
    class="rounded-xl p-4 space-y-3"
    style="background: rgba(229, 169, 62, 0.06); border: 1px solid rgba(229, 169, 62, 0.16);"
  >
    <div class="flex items-center gap-2">
      <UIcon name="i-lucide-inbox" class="size-4" style="color: var(--accent);" />
      <h2 class="text-[13px] font-medium" style="color: var(--text-primary);">Needs you</h2>
      <span class="text-[11px] font-mono text-meta">{{ attentionRuns.length }}</span>
      <NuxtLink to="/workflows/history?attention=1" class="ml-auto text-[11px] hover:underline" style="color: var(--accent);">
        Open inbox
      </NuxtLink>
    </div>
    <ul class="space-y-1.5">
      <li v-for="run in attentionRuns" :key="`${run.workflowSlug}-${run.id}`">
        <NuxtLink
          :to="`/workflows/history/${run.workflowSlug}/${run.id}`"
          class="flex items-start gap-3 rounded-lg px-2.5 py-2 hover-bg"
        >
          <span
            class="mt-0.5 text-[10px] font-mono uppercase px-1.5 py-0.5 rounded-full"
            :style="run.status === 'failed'
              ? 'background: rgba(248, 113, 113, 0.12); color: var(--error);'
              : 'background: rgba(229, 169, 62, 0.12); color: var(--accent);'"
          >
            {{ run.status }}
          </span>
          <span class="min-w-0 flex-1">
            <span class="block text-[12px] font-medium truncate" style="color: var(--text-primary);">{{ run.workflowName }}</span>
            <span class="block text-[11px] truncate" style="color: var(--text-tertiary);">{{ reason(run) }} · {{ run.initialPrompt }}</span>
          </span>
        </NuxtLink>
      </li>
    </ul>
  </section>
</template>
