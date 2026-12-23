<script setup lang="ts">
import { Handle, Position } from '@vue-flow/core'
import type { ReviewVerdict, WorkflowStepReview } from '~/types'
import { getAgentColor } from '~/utils/colors'
import { getModelLabel } from '~/utils/models'

const props = defineProps<{
  data: {
    label: string
    agentSlug: string
    agentColor?: string
    agentModel?: string
    stepNumber: number
    phase?: string
    prompt?: string
    skills?: string[]
    enabled?: boolean
    pause?: 'always' | 'never'
    review?: WorkflowStepReview
    reviewVerdict?: ReviewVerdict
    reworkCount?: number
    parallel?: boolean
    status?: 'pending' | 'running' | 'completed' | 'failed' | 'skipped'
  }
  selected?: boolean
}>()

const emit = defineEmits<{
  remove: []
}>()

const color = computed(() => getAgentColor(props.data.agentColor))
const modelLabel = computed(() => getModelLabel(props.data.agentModel) ?? 'Default')

const reviewBadgeLabel = computed(() => {
  if (!props.data.review?.enabled) return ''
  if (props.data.review.mode === 'agent') return 'Auto Gate'
  if (props.data.review.mode === 'both') return 'Dual Gate'
  return 'Human Gate'
})
</script>

<template>
  <div
    class="workflow-node relative rounded-xl overflow-visible group"
    style="width: 196px; background: var(--surface-raised); border: 1px solid var(--border-subtle);"
    :class="{
      'workflow-node--selected': selected && data.status !== 'running',
      'workflow-node--running': data.status === 'running',
      'workflow-node--completed': data.status === 'completed',
      'workflow-node--failed': data.status === 'failed',
      'workflow-node--skipped': data.status === 'skipped',
      'workflow-node--off': data.enabled === false,
    }"
  >
    <Handle type="target" :position="Position.Left" class="workflow-handle" />
    <div class="absolute inset-x-0 top-0 h-[3px] rounded-t-xl" :style="{ background: color }" />
    <div class="px-2.5 pt-3 pb-2">
      <div class="flex items-center justify-between gap-1">
        <span class="flex items-center gap-1 text-[9px] font-mono" style="color: var(--text-disabled);">
          #{{ data.stepNumber }}
          <span v-if="data.phase" class="uppercase tracking-wider opacity-80">{{ data.phase }}</span>
          <UIcon v-if="data.status === 'running'" name="i-lucide-loader-circle" class="size-3 animate-spin" style="color: var(--accent);" />
          <UIcon v-else-if="data.status === 'completed'" name="i-lucide-check-circle" class="size-3" style="color: var(--success, #22c55e);" />
          <UIcon v-else-if="data.status === 'failed'" name="i-lucide-x-circle" class="size-3" style="color: var(--error);" />
        </span>
        <button
          class="nodrag nopan p-0.5 rounded opacity-0 group-hover:opacity-100 transition-opacity"
          style="color: var(--text-disabled);"
          title="Remove step"
          @pointerdown.stop
          @click.stop="emit('remove')"
        >
          <UIcon name="i-lucide-x" class="size-3" />
        </button>
      </div>
      <div class="text-[12px] font-medium truncate mt-1" style="color: var(--text-primary);">{{ data.label }}</div>
      <div class="flex items-center gap-1 mt-1">
        <span v-if="data.enabled === false" class="text-[9px]" style="color: var(--text-disabled);">Off</span>
        <span v-else class="text-[9px] truncate" style="color: var(--text-disabled);">{{ modelLabel }}</span>
        <span
          v-if="data.parallel"
          class="text-[8px] font-mono px-1 py-0.5 rounded"
          style="background: rgba(229, 169, 62, 0.12); color: var(--accent);"
          title="This step can run in parallel with a sibling branch"
        >
          Parallel
        </span>
        <UIcon v-if="data.pause === 'never'" name="i-lucide-fast-forward" class="size-3 shrink-0" style="color: var(--success, #22c55e);" title="Automated (continues without pausing)" />
        <UIcon v-else-if="data.pause === 'always'" name="i-lucide-pause" class="size-3 shrink-0" style="color: var(--accent);" title="Pauses for human approval" />
        <UIcon
          v-if="data.prompt?.trim()"
          name="i-lucide-message-square-text"
          class="size-3 shrink-0"
          style="color: var(--accent);"
          title="This step has its own instructions"
        />
      </div>

      <div v-if="data.review?.enabled || (data.skills && data.skills.length) || data.reviewVerdict" class="flex flex-wrap items-center gap-1 mt-1.5 pt-1.5" style="border-top: 1px solid var(--border-subtle);">
        <span
          v-if="data.review?.enabled"
          class="inline-flex items-center gap-0.5 text-[9px] font-mono px-1.5 py-0.5 rounded"
          style="background: rgba(229, 169, 62, 0.12); color: var(--accent);"
          :title="`Review gate (${data.review.mode})`"
        >
          <UIcon name="i-lucide-shield-check" class="size-2.5" />
          {{ reviewBadgeLabel }}
        </span>
        <span
          v-if="data.skills && data.skills.length"
          class="inline-flex items-center gap-0.5 text-[9px] font-mono px-1.5 py-0.5 rounded"
          style="background: var(--surface-base); color: var(--text-tertiary);"
          :title="data.skills.join(', ')"
        >
          <UIcon name="i-lucide-sparkles" class="size-2.5" />
          {{ data.skills.length }}
        </span>
        <span
          v-if="data.reviewVerdict === 'approved'"
          class="inline-flex items-center text-[9px] font-mono px-1.5 py-0.5 rounded"
          style="background: rgba(34, 197, 94, 0.14); color: var(--success, #22c55e);"
        >
          Approved
        </span>
        <span
          v-else-if="data.reviewVerdict === 'changes_requested'"
          class="inline-flex items-center text-[9px] font-mono px-1.5 py-0.5 rounded"
          style="background: rgba(248, 113, 113, 0.14); color: var(--error);"
        >
          Rework{{ data.reworkCount ? ` #${data.reworkCount}` : '' }}
        </span>
      </div>
    </div>
    <Handle type="source" :position="Position.Right" class="workflow-handle" />
  </div>
</template>

<style scoped>
.workflow-node--selected {
  border-color: var(--accent) !important;
  box-shadow: 0 0 0 1px var(--accent);
}
.workflow-node--running {
  border-color: var(--accent) !important;
  box-shadow: 0 0 15px var(--accent-glow);
  animation: nodePulse 1.5s ease-in-out infinite;
}
.workflow-node--completed { border-color: var(--success, #22c55e) !important; }
.workflow-node--failed { border-color: var(--error) !important; }
.workflow-node--skipped,
.workflow-node--off { opacity: 0.45; }

:deep(.workflow-handle) {
  width: 12px;
  height: 12px;
  background: var(--accent);
  border: 2px solid var(--surface-base);
}

@keyframes nodePulse {
  0%, 100% { box-shadow: 0 0 10px var(--accent-glow); }
  50% { box-shadow: 0 0 25px var(--accent-glow); }
}
</style>
