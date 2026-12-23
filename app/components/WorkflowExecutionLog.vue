<script setup lang="ts">
import type { StepExecution, WorkflowStep } from '~/types'
import type { WorkflowPauseReason } from '~/composables/useWorkflowExecution'
import { renderMarkdown } from '~/utils/markdown'

const props = defineProps<{
  steps: readonly StepExecution[]
  workflowSteps: WorkflowStep[]
  currentStepIndex: number
  isPaused: boolean
  pausedReason?: WorkflowPauseReason
  isComplete: boolean
  canRetry?: boolean
  runningCount?: number
  nextStepLabels?: string[]
}>()

const emit = defineEmits<{
  continue: []
  continueWith: [text: string]
  respond: [reply: string]
  approveReview: [note?: string]
  requestChanges: [feedback: string, targetStepId?: string]
  stop: []
  retry: []
  skip: []
}>()

const toast = useToast()

async function copyText(label: string, value?: string) {
  if (!value) return
  try {
    await navigator.clipboard.writeText(value)
    toast.add({ title: `${label} copied`, color: 'success' })
  } catch {
    toast.add({ title: `Could not copy ${label.toLowerCase()}`, color: 'error' })
  }
}

const expandedStep = ref<string | null>(null)
const editMode = ref(false)
const respondMode = ref(false)
const reworkMode = ref(false)
const editText = ref('')
const replyText = ref('')
const approvalNote = ref('')
const reworkFeedback = ref('')
const reworkTargetId = ref('')
const checkedCriteria = ref<Record<number, boolean>>({})

const currentWorkflowStep = computed(() =>
  props.currentStepIndex >= 0 ? props.workflowSteps[props.currentStepIndex] || null : null,
)
const currentExecStep = computed(() =>
  props.currentStepIndex >= 0 ? props.steps[props.currentStepIndex] || null : null,
)
const isReviewGate = computed(() =>
  Boolean(props.isPaused && (props.pausedReason === 'review' || props.pausedReason === 'escalated' || currentWorkflowStep.value?.review?.enabled)),
)

const reworkTargets = computed(() => {
  if (props.currentStepIndex < 0) return []
  return props.workflowSteps.slice(0, props.currentStepIndex + 1).filter(s => s.enabled !== false)
})

// Auto-expand the current/paused step
watch(() => props.currentStepIndex, (idx) => {
  if (idx >= 0 && idx < props.workflowSteps.length) {
    expandedStep.value = props.workflowSteps[idx]!.id
  }
})

watch(() => props.steps.filter(step => step.status === 'running').map(step => step.stepId).join('|'), (ids) => {
  const first = ids.split('|').find(Boolean)
  if (first) expandedStep.value = first
})

// Reset modes when pause state changes
watch(() => props.isPaused, (paused) => {
  if (paused) {
    editMode.value = false
    respondMode.value = false
    reworkMode.value = false
    const currentStep = props.steps[props.currentStepIndex]
    const ws = props.workflowSteps[props.currentStepIndex]
    editText.value = currentStep?.output || ''
    replyText.value = ''
    approvalNote.value = ''
    reworkFeedback.value = ''
    reworkTargetId.value = ws?.review?.reworkTargetStepId || ws?.id || ''
    checkedCriteria.value = {}
  }
})

function toggleStep(stepId: string) {
  expandedStep.value = expandedStep.value === stepId ? null : stepId
}

function stepLabel(stepId: string): string {
  const ws = props.workflowSteps.find(s => s.id === stepId)
  return ws?.label || 'Step'
}

function formatDuration(exec: StepExecution): string {
  if (!exec.startedAt || !exec.completedAt) return ''
  const ms = exec.completedAt - exec.startedAt
  if (ms < 1000) return `${ms}ms`
  return `${(ms / 1000).toFixed(1)}s`
}

function onContinue() {
  editMode.value = false
  respondMode.value = false
  reworkMode.value = false
  emit('continue')
}

function onApproveReview() {
  emit('approveReview', approvalNote.value.trim() || undefined)
  approvalNote.value = ''
}

function onRequestChanges() {
  if (!reworkFeedback.value.trim()) return
  reworkMode.value = false
  emit('requestChanges', reworkFeedback.value.trim(), reworkTargetId.value || undefined)
  reworkFeedback.value = ''
}

function onContinueEdited() {
  if (!editText.value.trim()) return
  editMode.value = false
  emit('continueWith', editText.value.trim())
}

function onRespond() {
  if (!replyText.value.trim()) return
  respondMode.value = false
  emit('respond', replyText.value.trim())
}

const statusConfig: Record<string, { color: string; icon: string; label: string }> = {
  pending: { color: 'var(--text-disabled)', icon: 'i-lucide-clock', label: 'Pending' },
  running: { color: 'var(--accent)', icon: 'i-lucide-loader-2', label: 'Running' },
  completed: { color: 'var(--success, #22c55e)', icon: 'i-lucide-check-circle', label: 'Completed' },
  failed: { color: 'var(--error)', icon: 'i-lucide-x-circle', label: 'Failed' },
  skipped: { color: 'var(--text-disabled)', icon: 'i-lucide-skip-forward', label: 'Skipped' },
}

const nextStepLabel = computed(() => {
  if (!props.isPaused) return ''
  const labels = props.nextStepLabels || []
  if (!labels.length) return ''
  if (labels.length === 1) return labels[0]!
  return labels.join(' + ')
})

const reworkTargetLabel = computed(() => {
  const id = reworkTargetId.value || currentWorkflowStep.value?.review?.reworkTargetStepId
  if (!id) return 'this step'
  return stepLabel(id)
})
</script>

<template>
  <div
    class="rounded-xl overflow-hidden"
    style="border: 1px solid var(--border-subtle); background: var(--surface-raised);"
  >
    <div class="px-4 py-2.5 flex items-center gap-2" style="border-bottom: 1px solid var(--border-subtle);">
      <UIcon name="i-lucide-scroll-text" class="size-3.5" style="color: var(--accent);" />
      <h3 class="text-section-label flex-1">Execution Log</h3>
      <span
        v-if="(runningCount || 0) > 1"
        class="text-[10px] font-medium px-2 py-0.5 rounded-full"
        style="background: rgba(229, 169, 62, 0.12); color: var(--accent);"
      >
        {{ runningCount }} running in parallel
      </span>
      <span
        v-else-if="isComplete"
        class="text-[10px] font-medium px-2 py-0.5 rounded-full"
        style="background: rgba(34, 197, 94, 0.1); color: var(--success, #22c55e);"
      >
        Workflow complete
      </span>
    </div>

    <div class="divide-y" style="divide-color: var(--border-subtle); max-height: 420px; overflow-y: auto;">
      <div
        v-for="(exec, idx) in steps"
        :key="exec.stepId"
        class="group"
      >
        <!-- Step header -->
        <button
          class="w-full flex items-center gap-2.5 px-4 py-2.5 text-left hover-bg transition-colors"
          @click="toggleStep(exec.stepId)"
        >
          <UIcon
            :name="statusConfig[exec.status]?.icon || 'i-lucide-clock'"
            class="size-3.5 shrink-0"
            :class="{ 'animate-spin': exec.status === 'running' }"
            :style="{ color: statusConfig[exec.status]?.color }"
          />
          <span class="text-[12px] font-medium flex-1 truncate" style="color: var(--text-primary);">
            #{{ idx + 1 }} {{ stepLabel(exec.stepId) }}
          </span>
          <span
            v-if="exec.review?.verdict === 'approved'"
            class="text-[10px] font-mono px-1.5 py-0.5 rounded-full"
            style="background: rgba(34, 197, 94, 0.12); color: var(--success, #22c55e);"
          >
            Approved
          </span>
          <span
            v-else-if="exec.review?.verdict === 'changes_requested'"
            class="text-[10px] font-mono px-1.5 py-0.5 rounded-full"
            style="background: rgba(248, 113, 113, 0.12); color: var(--error);"
          >
            Changes Requested (Cycle {{ exec.review.cycle }})
          </span>
          <span
            class="text-[10px] font-mono px-1.5 py-0.5 rounded-full"
            :style="{ color: statusConfig[exec.status]?.color, background: statusConfig[exec.status]?.color + '15' }"
          >
            {{ statusConfig[exec.status]?.label }}
          </span>
          <span v-if="formatDuration(exec)" class="text-[10px] font-mono text-meta">
            {{ formatDuration(exec) }}
          </span>
          <UIcon
            name="i-lucide-chevron-down"
            class="size-3 text-meta transition-transform"
            :class="{ 'rotate-180': expandedStep === exec.stepId }"
          />
        </button>

        <!-- Step details -->
        <div v-if="expandedStep === exec.stepId" class="px-4 pb-3 space-y-2">
          <div v-if="exec.skills?.length" class="flex flex-wrap items-center gap-1">
            <span class="text-[10px] text-meta">Skills:</span>
            <span
              v-for="sk in exec.skills"
              :key="sk"
              class="text-[10px] font-mono px-1.5 py-0.5 rounded"
              style="background: var(--surface-base); border: 1px solid var(--border-subtle); color: var(--text-secondary);"
            >
              {{ sk }}
            </span>
          </div>

          <!-- Input -->
          <details v-if="exec.input" class="group/input">
            <summary class="text-[10px] font-mono text-meta cursor-pointer select-none">
              Input
            </summary>
            <div
              class="mt-1 rounded-lg p-2.5 text-[11px] font-mono leading-relaxed max-h-32 overflow-y-auto"
              style="background: var(--surface-base); border: 1px solid var(--border-subtle); color: var(--text-secondary);"
            >
              <pre class="whitespace-pre-wrap">{{ exec.input }}</pre>
            </div>
          </details>

          <!-- Output -->
          <div v-if="exec.output">
            <div class="flex items-center gap-2 mb-1">
              <div class="text-[10px] font-mono text-meta">Output</div>
              <button
                type="button"
                class="text-[10px] hover:underline"
                style="color: var(--accent);"
                @click="copyText('Handoff packet', exec.output)"
              >
                Copy handoff
              </button>
            </div>
            <div
              class="rounded-lg p-2.5 text-[12px] leading-relaxed max-h-72 overflow-y-auto prose-sm"
              style="background: var(--surface-base); border: 1px solid var(--border-subtle); color: var(--text-secondary);"
              v-html="renderMarkdown(exec.output)"
            />
          </div>

          <!-- Error -->
          <div
            v-if="exec.error"
            class="rounded-lg p-2.5 text-[11px]"
            style="background: rgba(248, 113, 113, 0.06); border: 1px solid rgba(248, 113, 113, 0.12); color: var(--error);"
          >
            {{ exec.error }}
          </div>
        </div>
      </div>
    </div>

    <!-- Pause / Review Gate bar -->
    <div
      v-if="isPaused"
      class="px-4 py-3 space-y-3"
      style="border-top: 1px solid var(--border-subtle); background: rgba(229, 169, 62, 0.05);"
    >
      <!-- Review gate header & checklist -->
      <div v-if="isReviewGate && currentWorkflowStep" class="space-y-2">
        <div class="flex flex-wrap items-center gap-2">
          <UIcon name="i-lucide-shield-check" class="size-4" style="color: var(--accent);" />
          <span class="text-[12px] font-semibold" style="color: var(--text-primary);">
            Review Gate: {{ currentWorkflowStep.label }}
          </span>
          <span
            v-if="pausedReason === 'escalated'"
            class="text-[10px] font-mono px-2 py-0.5 rounded-full"
            style="background: rgba(248, 113, 113, 0.14); color: var(--error);"
          >
            Escalated — max auto-rework cycles reached
          </span>
          <span
            v-else-if="currentExecStep?.review?.verdict === 'approved'"
            class="text-[10px] font-mono px-2 py-0.5 rounded-full"
            style="background: rgba(34, 197, 94, 0.14); color: var(--success, #22c55e);"
          >
            Agent verdict: APPROVED
          </span>
          <span
            v-else-if="currentExecStep?.review?.verdict === 'changes_requested'"
            class="text-[10px] font-mono px-2 py-0.5 rounded-full"
            style="background: rgba(248, 113, 113, 0.14); color: var(--error);"
          >
            Agent verdict: CHANGES REQUESTED
          </span>
          <span v-if="currentExecStep?.reworkCount" class="text-[10px] font-mono text-meta ml-auto">
            Rework cycles: {{ currentExecStep.reworkCount }} / {{ currentWorkflowStep.review?.maxReworkCycles ?? 2 }}
          </span>
        </div>

        <div
          v-if="currentWorkflowStep.review?.criteria?.length"
          class="rounded-lg p-2.5 space-y-1.5"
          style="background: var(--surface-base); border: 1px solid var(--border-subtle);"
        >
          <div class="text-[10px] font-mono uppercase tracking-wider text-meta">Review Checklist</div>
          <label
            v-for="(item, cIdx) in currentWorkflowStep.review.criteria"
            :key="cIdx"
            class="flex items-start gap-2 text-[11px] cursor-pointer"
            style="color: var(--text-secondary);"
          >
            <input v-model="checkedCriteria[cIdx]" type="checkbox" class="mt-0.5" />
            <span :class="{ 'line-through opacity-60': checkedCriteria[cIdx] }">{{ item }}</span>
          </label>
        </div>
      </div>

      <!-- Default action buttons -->
      <div v-if="!editMode && !respondMode && !reworkMode">
        <p v-if="!isReviewGate" class="text-[12px] mb-2" style="color: var(--text-secondary);">
          Step complete. Review the output, then choose what to do next.
        </p>

        <div v-if="isReviewGate" class="space-y-2">
          <input
            v-model="approvalNote"
            placeholder="Optional sign-off note passed to the next step..."
            class="field-input w-full text-[12px]"
          />
          <div class="flex items-center gap-2 flex-wrap">
            <UButton
              :label="nextStepLabel ? `Approve & Continue to ${nextStepLabel}` : 'Approve & Finish Workflow'"
              icon="i-lucide-check"
              size="sm"
              color="success"
              @click="onApproveReview"
            />
            <UButton
              :label="`Request Changes → ${reworkTargetLabel}`"
              icon="i-lucide-rotate-ccw"
              size="sm"
              color="warning"
              variant="soft"
              @click="() => { reworkMode = true }"
            />
            <UButton
              label="Edit output"
              icon="i-lucide-pencil"
              size="sm"
              variant="soft"
              @click="() => { editMode = true }"
            />
            <UButton
              label="Reply to agent"
              icon="i-lucide-message-circle"
              size="sm"
              variant="soft"
              @click="() => { respondMode = true }"
            />
            <UButton
              label="Retry step"
              icon="i-lucide-refresh-cw"
              size="sm"
              variant="soft"
              @click="emit('retry')"
            />
            <UButton
              label="Skip step"
              icon="i-lucide-skip-forward"
              size="sm"
              variant="ghost"
              @click="emit('skip')"
            />
            <UButton
              label="Stop"
              icon="i-lucide-square"
              size="sm"
              variant="ghost"
              color="error"
              @click="emit('stop')"
            />
          </div>
        </div>

        <div v-else class="flex items-center gap-2 flex-wrap">
          <UButton
            :label="nextStepLabel ? `Continue to ${nextStepLabel}` : 'Finish'"
            icon="i-lucide-arrow-right"
            size="sm"
            @click="onContinue"
          />
          <UButton
            label="Edit output"
            icon="i-lucide-pencil"
            size="sm"
            variant="soft"
            @click="() => { editMode = true }"
          />
          <UButton
            label="Reply to agent"
            icon="i-lucide-message-circle"
            size="sm"
            variant="soft"
            @click="() => { respondMode = true }"
          />
          <UButton
            label="Retry step"
            icon="i-lucide-refresh-cw"
            size="sm"
            variant="soft"
            @click="emit('retry')"
          />
          <UButton
            label="Skip step"
            icon="i-lucide-skip-forward"
            size="sm"
            variant="ghost"
            @click="emit('skip')"
          />
          <UButton
            label="Stop"
            icon="i-lucide-square"
            size="sm"
            variant="ghost"
            color="error"
            @click="emit('stop')"
          />
        </div>
      </div>

      <!-- Request Changes / Rework mode -->
      <div v-if="reworkMode" class="space-y-2">
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-[11px]" style="color: var(--text-tertiary);">Send rework feedback to:</span>
          <select v-model="reworkTargetId" class="field-input text-[11px]">
            <option v-for="target in reworkTargets" :key="target.id" :value="target.id">
              {{ target.label }}
            </option>
          </select>
        </div>
        <textarea
          v-model="reworkFeedback"
          rows="4"
          class="field-input w-full resize-none text-[12px]"
          placeholder="Describe the changes required before this review gate can pass..."
        />
        <div class="flex items-center gap-2">
          <UButton label="Send Back for Rework" icon="i-lucide-rotate-ccw" size="sm" color="warning" :disabled="!reworkFeedback.trim()" @click="onRequestChanges" />
          <UButton label="Cancel" size="sm" variant="ghost" color="neutral" @click="() => { reworkMode = false }" />
        </div>
      </div>

      <!-- Edit mode: modify output before passing to next step -->
      <div v-if="editMode" class="space-y-2">
        <p class="text-[11px]" style="color: var(--text-tertiary);">
          Edit the output before it's passed to the next step.
        </p>
        <textarea
          v-model="editText"
          rows="4"
          class="field-input w-full resize-none font-mono text-[12px]"
        />
        <div class="flex items-center gap-2">
          <UButton label="Continue with edited text" size="sm" :disabled="!editText.trim()" @click="onContinueEdited" />
          <UButton label="Cancel" size="sm" variant="ghost" color="neutral" @click="() => { editMode = false }" />
        </div>
      </div>

      <!-- Respond mode: reply to the agent (re-runs same step) -->
      <div v-if="respondMode" class="space-y-2">
        <p class="text-[11px]" style="color: var(--text-tertiary);">
          Reply to the agent. It will process your response and try again.
        </p>
        <textarea
          v-model="replyText"
          rows="3"
          class="field-input w-full resize-none text-[12px]"
          placeholder="Type your answer to the agent's questions..."
        />
        <div class="flex items-center gap-2">
          <UButton label="Send reply" icon="i-lucide-send" size="sm" :disabled="!replyText.trim()" @click="onRespond" />
          <UButton label="Cancel" size="sm" variant="ghost" color="neutral" @click="() => { respondMode = false }" />
        </div>
      </div>
    </div>

    <div
      v-if="canRetry && !isPaused && !isComplete"
      class="px-4 py-3 flex flex-wrap items-center gap-2"
      style="border-top: 1px solid var(--border-subtle); background: rgba(248, 113, 113, 0.05);"
    >
      <span class="text-[12px] flex-1" style="color: var(--text-secondary);">This run stopped on a failed step. Retry it or skip ahead.</span>
      <UButton label="Retry failed step" icon="i-lucide-refresh-cw" size="sm" @click="emit('retry')" />
      <UButton label="Skip failed step" icon="i-lucide-skip-forward" size="sm" variant="soft" @click="emit('skip')" />
    </div>
  </div>
</template>
