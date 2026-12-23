<script setup lang="ts">
import type { WorkflowRun, WorkflowRunStatus, WorkflowRunStep, WorkflowRunSummary } from '~/types'
import { renderMarkdown } from '~/utils/markdown'
import { compareRuns, downloadTextFile, exportRunMarkdown, stepDurationMs } from '~/utils/workflowOps'

const route = useRoute()
const router = useRouter()
const toast = useToast()
const { fetchOne, remove, update, listForWorkflow } = useWorkflowRuns()

const slug = route.params.slug as string
const runId = route.params.runId as string
const run = ref<WorkflowRun | null>(null)
const loading = ref(true)
const error = ref<string | null>(null)
const selectedStepId = ref<string | null>(null)
const detailTab = ref<'output' | 'input' | 'thinking' | 'tools' | 'logs' | 'reviews'>('output')
const notes = ref('')
const logQuery = ref('')
const siblingRuns = ref<WorkflowRunSummary[]>([])
const compareId = ref('')
const compareRun = ref<WorkflowRun | null>(null)
const savingNotes = ref(false)
const notesOpen = ref(false)
const compareOpen = ref(false)
const promptOpen = ref(false)
const moreOpen = ref(false)

const statusStyle: Record<WorkflowRunStatus, { color: string; bg: string }> = {
  running: { color: 'var(--accent)', bg: 'rgba(229, 169, 62, 0.12)' },
  paused: { color: 'var(--accent)', bg: 'rgba(229, 169, 62, 0.12)' },
  completed: { color: 'var(--success, #22c55e)', bg: 'rgba(34, 197, 94, 0.12)' },
  failed: { color: 'var(--error)', bg: 'rgba(248, 113, 113, 0.12)' },
  cancelled: { color: 'var(--text-disabled)', bg: 'var(--surface-raised)' },
}

const stepStatusColor: Record<string, string> = {
  pending: 'var(--text-disabled)',
  running: 'var(--accent)',
  completed: 'var(--success, #22c55e)',
  failed: 'var(--error)',
  skipped: 'var(--text-disabled)',
}

async function loadRun() {
  loading.value = true
  error.value = null
  try {
    run.value = await fetchOne(slug, runId)
    notes.value = run.value.notes || ''
    siblingRuns.value = (await listForWorkflow(slug)).filter(item => item.id !== runId)
    if (!selectedStepId.value) {
      selectedStepId.value = run.value.steps.find(step => step.status !== 'pending')?.stepId || run.value.steps[0]?.stepId || null
    }
  } catch (e: any) {
    error.value = e.data?.message || e.message || 'Run not found'
  } finally {
    loading.value = false
  }
}

onMounted(loadRun)

const selectedStep = computed<WorkflowRunStep | null>(() =>
  run.value?.steps.find(step => step.stepId === selectedStepId.value) || null,
)

const completedCount = computed(() => run.value?.steps.filter(step => step.status === 'completed').length || 0)
const projectLabel = computed(() => {
  const path = run.value?.projectDir
  if (!path) return ''
  return path.split('/').filter(Boolean).pop() || path
})
const promptIsLong = computed(() => (run.value?.initialPrompt || '').length > 96)
const detailTabs = computed(() => {
  const step = selectedStep.value
  return [
    { id: 'output' as const, label: 'Output' },
    { id: 'input' as const, label: 'Input' },
    { id: 'thinking' as const, label: 'Thinking' },
    { id: 'tools' as const, label: `Tools (${step?.toolCalls?.length || 0})` },
    { id: 'logs' as const, label: `Logs (${step?.logs?.length || 0})` },
    { id: 'reviews' as const, label: `Reviews (${step?.reviewHistory?.length || 0})` },
  ]
})

function formatWhen(iso?: string) {
  return iso ? new Date(iso).toLocaleString() : '—'
}

function overlapped(step: WorkflowRunStep) {
  if (!run.value || !step.startedAt || !step.completedAt) return false
  return run.value.steps.some(other =>
    other.stepId !== step.stepId
    && other.startedAt
    && other.completedAt
    && other.startedAt < step.completedAt!
    && step.startedAt! < other.completedAt,
  )
}

function formatDuration(ms?: number) {
  if (!ms) return '—'
  if (ms < 1000) return `${ms}ms`
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${seconds}s`
  const mins = Math.floor(seconds / 60)
  return `${mins}m ${seconds % 60}s`
}

function durationWidth(step: WorkflowRunStep) {
  const ms = stepDurationMs(step)
  if (!ms) return '0%'
  return `${Math.max(8, (ms / maxStepDuration.value) * 100)}%`
}

function formatJson(value: unknown) {
  if (value == null) return ''
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

const canResume = computed(() => run.value && ['paused', 'failed', 'running', 'cancelled'].includes(run.value.status))
const maxStepDuration = computed(() => Math.max(1, ...(run.value?.steps.map(stepDurationMs) || [1])))
const filteredLogs = computed(() => {
  const logs = selectedStep.value?.logs || []
  const q = logQuery.value.trim().toLowerCase()
  if (!q) return logs
  return logs.filter(log => `${log.type} ${log.message} ${log.detail || ''}`.toLowerCase().includes(q))
})
const compareRows = computed(() => run.value && compareRun.value ? compareRuns(run.value, compareRun.value) : [])

function closeMore() {
  moreOpen.value = false
}

async function saveNotes() {
  if (!run.value) return
  savingNotes.value = true
  try {
    run.value = await update(slug, runId, { notes: notes.value })
    toast.add({ title: 'Notes saved', color: 'success' })
  } catch (e: any) {
    toast.add({ title: 'Could not save notes', description: e.data?.message || e.message, color: 'error' })
  } finally {
    savingNotes.value = false
  }
}

async function togglePin() {
  closeMore()
  if (!run.value) return
  try {
    run.value = await update(slug, runId, { pinned: !run.value.pinned })
  } catch (e: any) {
    toast.add({ title: 'Could not update pin', description: e.data?.message || e.message, color: 'error' })
  }
}

function exportRun() {
  closeMore()
  if (!run.value) return
  downloadTextFile(`${run.value.workflowSlug}-${run.value.id}.md`, exportRunMarkdown(run.value))
}

async function copyOutput() {
  if (!selectedStep.value?.output) return
  await navigator.clipboard.writeText(selectedStep.value.output)
  toast.add({ title: 'Step output copied', color: 'success' })
}

async function loadCompare() {
  if (!compareId.value) {
    compareRun.value = null
    return
  }
  compareRun.value = await fetchOne(slug, compareId.value)
}

async function deleteRun() {
  closeMore()
  if (!run.value) return
  try {
    await remove(slug, runId)
    toast.add({ title: 'Run deleted', color: 'success' })
    router.push(`/workflows/history?workflow=${encodeURIComponent(slug)}`)
  } catch (e: any) {
    toast.add({ title: 'Failed to delete run', description: e.data?.message || e.message, color: 'error' })
  }
}

function refreshRun() {
  closeMore()
  loadRun()
}
</script>

<template>
  <div class="flex flex-col h-full min-h-0 overflow-hidden">
    <PageHeader
      :title="run?.workflowName || 'Workflow run'"
      :back-to="`/workflows/history?workflow=${encodeURIComponent(slug)}`"
      back-label="Back to run history"
    >
      <template #subtitle>
        <div class="flex items-center gap-2 min-w-0">
          <span
            v-if="run"
            class="inline-flex shrink-0 text-[10px] font-mono px-1.5 py-0.5 rounded-full uppercase"
            :style="{ color: statusStyle[run.status].color, background: statusStyle[run.status].bg }"
          >
            {{ run.status }}
          </span>
          <p class="text-[11px] font-mono text-meta truncate min-w-0">{{ runId }}</p>
        </div>
      </template>
      <template #right>
        <UButton
          v-if="canResume"
          :to="`/workflows/${slug}?resume=${encodeURIComponent(runId)}`"
          label="Resume"
          icon="i-lucide-play"
          size="sm"
        />
        <UButton
          :to="`/workflows/${slug}?rerun=${encodeURIComponent(runId)}`"
          label="Rerun"
          icon="i-lucide-rotate-ccw"
          size="sm"
          variant="soft"
        />
        <UPopover v-model:open="moreOpen" :ui="{ width: 'w-48' }">
          <UButton label="More" icon="i-lucide-ellipsis" size="sm" variant="soft" aria-label="More run actions" />
          <template #content>
            <div class="py-1">
              <button
                type="button"
                class="w-full flex items-center gap-2 px-3 py-1.5 text-left text-[12px] hover-bg"
                style="color: var(--text-primary);"
                @click="togglePin"
              >
                <UIcon :name="run?.pinned ? 'i-lucide-pin-off' : 'i-lucide-pin'" class="size-3.5 shrink-0" />
                {{ run?.pinned ? 'Unpin' : 'Pin' }}
              </button>
              <button
                type="button"
                class="w-full flex items-center gap-2 px-3 py-1.5 text-left text-[12px] hover-bg"
                style="color: var(--text-primary);"
                @click="exportRun"
              >
                <UIcon name="i-lucide-download" class="size-3.5 shrink-0" />
                Export
              </button>
              <NuxtLink
                :to="`/workflows/${slug}`"
                class="w-full flex items-center gap-2 px-3 py-1.5 text-left text-[12px] hover-bg"
                style="color: var(--text-primary);"
                @click="closeMore"
              >
                <UIcon name="i-lucide-waypoints" class="size-3.5 shrink-0" />
                Open workflow
              </NuxtLink>
              <button
                type="button"
                class="w-full flex items-center gap-2 px-3 py-1.5 text-left text-[12px] hover-bg"
                style="color: var(--text-primary);"
                @click="refreshRun"
              >
                <UIcon name="i-lucide-refresh-cw" class="size-3.5 shrink-0" />
                Refresh
              </button>
              <button
                type="button"
                class="w-full flex items-center gap-2 px-3 py-1.5 text-left text-[12px] hover-bg"
                style="color: var(--error);"
                @click="deleteRun"
              >
                <UIcon name="i-lucide-trash-2" class="size-3.5 shrink-0" />
                Delete
              </button>
            </div>
          </template>
        </UPopover>
      </template>
    </PageHeader>

    <div v-if="error" class="px-6 py-4">
      <div class="rounded-xl px-4 py-3" style="background: rgba(248, 113, 113, 0.06); border: 1px solid rgba(248, 113, 113, 0.12); color: var(--error);">
        {{ error }}
      </div>
    </div>

    <div v-else-if="loading" class="px-6 py-4">
      <SkeletonCard />
    </div>

    <div v-else-if="run" class="flex-1 min-h-0 flex flex-col">
      <div class="shrink-0 px-4 py-2.5 space-y-2" style="border-bottom: 1px solid var(--border-subtle);">
        <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px]">
          <div class="flex items-baseline gap-1.5 min-w-0">
            <span class="text-[10px] uppercase tracking-wide text-meta">Started</span>
            <span class="tabular-nums" style="color: var(--text-primary);">{{ formatWhen(run.startedAt) }}</span>
          </div>
          <div class="flex items-baseline gap-1.5">
            <span class="text-[10px] uppercase tracking-wide text-meta">Duration</span>
            <span class="font-mono tabular-nums" style="color: var(--text-primary);">{{ formatDuration(run.durationMs) }}</span>
          </div>
          <div class="flex items-baseline gap-1.5">
            <span class="text-[10px] uppercase tracking-wide text-meta">Progress</span>
            <span class="font-mono tabular-nums" style="color: var(--text-primary);">{{ completedCount }}/{{ run.steps.length }}</span>
          </div>
          <div class="flex items-baseline gap-1.5 min-w-0">
            <span class="text-[10px] uppercase tracking-wide text-meta shrink-0">{{ run.jiraIssueKey || 'Ticket' }}</span>
            <span
              v-if="projectLabel"
              class="truncate min-w-0"
              :title="run.projectDir"
              style="color: var(--text-secondary);"
            >{{ projectLabel }}</span>
            <span v-else class="text-meta">No project</span>
          </div>
        </div>

        <div class="flex items-start gap-2 min-w-0">
          <p
            class="text-[12px] leading-5 min-w-0 flex-1"
            :class="promptOpen || !promptIsLong ? '' : 'truncate'"
            style="color: var(--text-secondary);"
          >
            {{ run.initialPrompt }}
          </p>
          <button
            v-if="promptIsLong"
            type="button"
            class="shrink-0 text-[11px] font-medium px-1.5 py-0.5 rounded hover-bg"
            style="color: var(--text-accent);"
            :aria-expanded="promptOpen"
            @click="promptOpen = !promptOpen"
          >
            {{ promptOpen ? 'Less' : 'More' }}
          </button>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <p
            v-if="run.notes && !notesOpen"
            class="text-[12px] min-w-0 flex-1 truncate"
            style="color: var(--text-secondary);"
            :title="run.notes"
          >
            {{ run.notes }}
          </p>
          <div v-else class="flex-1" />
          <button
            type="button"
            class="text-[11px] font-medium px-2 py-1 rounded-md hover-bg"
            :style="notesOpen ? 'background: var(--accent-muted); color: var(--text-primary);' : 'color: var(--text-secondary); border: 1px solid var(--border-subtle);'"
            :aria-expanded="notesOpen"
            @click="notesOpen = !notesOpen"
          >
            Notes
          </button>
          <button
            type="button"
            class="text-[11px] font-medium px-2 py-1 rounded-md hover-bg"
            :style="compareOpen ? 'background: var(--accent-muted); color: var(--text-primary);' : 'color: var(--text-secondary); border: 1px solid var(--border-subtle);'"
            :aria-expanded="compareOpen"
            @click="compareOpen = !compareOpen"
          >
            Compare
          </button>
        </div>

        <div v-if="notesOpen" class="max-w-3xl space-y-1.5">
          <div class="text-[10px] uppercase tracking-wide text-meta">Operator notes</div>
          <div class="flex flex-col sm:flex-row sm:items-start gap-2">
            <textarea
              v-model="notes"
              rows="2"
              class="field-input flex-1 min-w-0 resize-none text-[12px]"
              placeholder="What should the next person know about this run?"
            />
            <UButton label="Save notes" size="xs" variant="soft" :loading="savingNotes" @click="saveNotes" />
          </div>
        </div>

        <div v-if="compareOpen" class="max-w-2xl space-y-2">
          <select v-model="compareId" class="field-input text-[12px]" @change="loadCompare">
            <option value="">Select a run</option>
            <option v-for="item in siblingRuns" :key="item.id" :value="item.id">
              {{ item.status }} · {{ item.id }}
            </option>
          </select>
          <p v-if="!siblingRuns.length" class="text-[12px] text-meta">No other runs to compare.</p>
          <div v-if="compareRows.length" class="max-h-32 overflow-y-auto space-y-0.5">
            <div
              v-for="row in compareRows"
              :key="row.stepId"
              class="grid grid-cols-[minmax(0,1fr)_76px_18px_76px_78px] items-center gap-2 text-[10px] font-mono"
            >
              <span class="min-w-0 truncate" style="color: var(--text-secondary);">{{ row.label }}</span>
              <span>{{ row.leftStatus }}</span>
              <span class="text-meta">vs</span>
              <span>{{ row.rightStatus }}</span>
              <span :style="{ color: row.sameOutput ? 'var(--success, #22c55e)' : 'var(--accent)' }">{{ row.sameOutput ? 'same' : 'changed' }}</span>
            </div>
          </div>
        </div>
      </div>

      <div class="flex-1 min-h-0 flex flex-col lg:flex-row">
        <aside
          class="lg:w-[260px] shrink-0 overflow-y-auto max-h-44 lg:max-h-none border-b lg:border-b-0 lg:border-e"
          style="border-color: var(--border-subtle); background: var(--surface-raised);"
        >
          <div class="px-3 pt-2.5 pb-1 flex items-center justify-between">
            <div class="text-[11px] font-medium" style="color: var(--text-secondary);">Steps</div>
            <div class="text-[10px] font-mono tabular-nums text-meta">{{ completedCount }}/{{ run.steps.length }}</div>
          </div>
          <button
            v-for="(step, idx) in run.steps"
            :key="step.stepId"
            type="button"
            class="w-full text-left px-3 py-1.5 hover-bg"
            :style="selectedStepId === step.stepId ? 'background: var(--surface-base);' : ''"
            :aria-current="selectedStepId === step.stepId ? 'true' : undefined"
            @click="selectedStepId = step.stepId"
          >
            <div class="flex items-center gap-2 min-w-0">
              <span class="text-[10px] font-mono shrink-0" style="color: var(--text-disabled);">#{{ idx + 1 }}</span>
              <span class="text-[12px] font-medium truncate min-w-0 flex-1" :title="step.label" style="color: var(--text-primary);">{{ step.label }}</span>
              <span class="text-[9px] font-mono uppercase shrink-0" :style="{ color: stepStatusColor[step.status] }">{{ step.status }}</span>
            </div>
            <div class="mt-1 flex items-center gap-2 min-w-0">
              <span class="h-1 flex-1 rounded-full overflow-hidden" style="background: var(--surface-inset);">
                <span
                  class="block h-full rounded-full"
                  :style="{ width: durationWidth(step), background: stepStatusColor[step.status] }"
                />
              </span>
              <span v-if="overlapped(step)" class="text-[9px] font-mono shrink-0" style="color: var(--accent);">parallel</span>
              <span class="w-12 text-right text-[10px] font-mono tabular-nums text-meta shrink-0">{{ formatDuration(stepDurationMs(step) || undefined) }}</span>
            </div>
            <div v-if="step.phase || step.reworkCount" class="text-[10px] mt-0.5 truncate" style="color: var(--text-disabled);">
              <span v-if="step.phase">{{ step.phase }}</span>
              <span v-if="step.reworkCount">{{ step.phase ? ' · ' : '' }}rework {{ step.reworkCount }}</span>
            </div>
          </button>
        </aside>

        <section v-if="selectedStep" class="flex-1 min-w-0 min-h-0 flex flex-col" style="background: var(--surface-raised);">
          <div class="shrink-0 px-4 pt-3 pb-2 space-y-2" style="border-bottom: 1px solid var(--border-subtle);">
            <div class="flex flex-wrap items-center gap-2 min-w-0">
              <h2 class="text-[14px] font-medium truncate min-w-0" style="color: var(--text-primary);">{{ selectedStep.label }}</h2>
              <span class="text-[10px] font-mono uppercase" :style="{ color: stepStatusColor[selectedStep.status] }">{{ selectedStep.status }}</span>
              <span v-if="selectedStep.review?.verdict" class="text-[10px] font-mono px-1.5 py-0.5 rounded" style="background: var(--surface-base);">
                {{ selectedStep.review.verdict.replace('_', ' ') }} · {{ selectedStep.review.reviewer }}
              </span>
              <span class="text-[10px] font-mono tabular-nums text-meta">{{ formatDuration(stepDurationMs(selectedStep) || undefined) }}</span>
              <span class="text-[10px] font-mono text-meta truncate min-w-0" :title="selectedStep.agentSlug">{{ selectedStep.agentSlug }}</span>
              <span v-if="selectedStep.sessionId" class="text-[10px] font-mono text-meta truncate min-w-0">session {{ selectedStep.sessionId }}</span>
              <UButton v-if="selectedStep.output" class="ml-auto" label="Copy output" icon="i-lucide-copy" size="xs" variant="ghost" @click="copyOutput" />
            </div>

            <div v-if="selectedStep.skills?.length" class="flex flex-wrap gap-1">
              <span
                v-for="skill in selectedStep.skills"
                :key="skill"
                class="text-[10px] font-mono px-1.5 py-0.5 rounded"
                style="background: var(--surface-base); border: 1px solid var(--border-subtle); color: var(--text-secondary);"
              >
                {{ skill }}
              </span>
            </div>

            <div class="flex flex-wrap gap-1">
              <button
                v-for="tab in detailTabs"
                :key="tab.id"
                type="button"
                class="text-[11px] px-2.5 py-1 rounded-md"
                :style="detailTab === tab.id
                  ? 'background: var(--accent-muted); color: var(--text-primary);'
                  : 'color: var(--text-tertiary);'"
                :aria-pressed="detailTab === tab.id"
                @click="detailTab = tab.id"
              >
                {{ tab.label }}
              </button>
            </div>
          </div>

          <div class="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-3">
            <div
              v-if="selectedStep.error"
              class="rounded-lg p-3 text-[12px]"
              style="background: rgba(248, 113, 113, 0.06); border: 1px solid rgba(248, 113, 113, 0.12); color: var(--error);"
            >
              {{ selectedStep.error }}
            </div>

            <div v-if="detailTab === 'output'" class="text-[12px] leading-relaxed prose-sm" style="color: var(--text-secondary);">
              <div v-if="selectedStep.output" v-html="renderMarkdown(selectedStep.output)" />
              <p v-else class="text-meta">No output recorded for this step.</p>
            </div>

            <pre v-else-if="detailTab === 'input'" class="text-[11px] font-mono whitespace-pre-wrap" style="color: var(--text-secondary);">{{ selectedStep.input || 'No input recorded.' }}</pre>

            <pre v-else-if="detailTab === 'thinking'" class="text-[11px] font-mono whitespace-pre-wrap" style="color: var(--text-secondary);">{{ selectedStep.thinking || 'No thinking recorded for this step.' }}</pre>

            <div v-else-if="detailTab === 'tools'" class="space-y-2">
              <div
                v-for="(tool, idx) in selectedStep.toolCalls || []"
                :key="tool.id || idx"
                class="rounded-lg p-3"
                style="background: var(--surface-base); border: 1px solid var(--border-subtle);"
              >
                <div class="flex items-center gap-2 text-[12px] min-w-0" style="color: var(--text-primary);">
                  <UIcon name="i-lucide-wrench" class="size-3.5 shrink-0" />
                  <span class="font-medium truncate min-w-0">{{ tool.toolName }}</span>
                  <span v-if="tool.isError" class="text-[10px] shrink-0" style="color: var(--error);">error</span>
                  <span v-if="tool.elapsed" class="text-[10px] font-mono text-meta ml-auto shrink-0">{{ tool.elapsed }}s</span>
                </div>
                <pre v-if="tool.input" class="mt-2 text-[11px] font-mono whitespace-pre-wrap" style="color: var(--text-secondary);">{{ formatJson(tool.input) }}</pre>
                <pre v-if="tool.result" class="mt-2 text-[11px] font-mono whitespace-pre-wrap max-h-64 overflow-y-auto" style="color: var(--text-secondary);">{{ formatJson(tool.result) }}</pre>
              </div>
              <p v-if="!(selectedStep.toolCalls || []).length" class="text-[12px] text-meta">No tool calls recorded for this step.</p>
            </div>

            <div v-else-if="detailTab === 'logs'" class="space-y-1.5">
              <input v-model="logQuery" placeholder="Search this step's logs..." class="field-search w-full max-w-sm" />
              <div
                v-for="(log, idx) in filteredLogs"
                :key="idx"
                class="rounded-lg px-3 py-2"
                style="background: var(--surface-base); border: 1px solid var(--border-subtle);"
              >
                <div class="flex items-center gap-2 text-[10px] font-mono text-meta">
                  <span>{{ new Date(log.timestamp).toLocaleTimeString() }}</span>
                  <span class="uppercase">{{ log.type }}</span>
                </div>
                <div class="text-[12px] mt-0.5" style="color: var(--text-primary);">{{ log.message }}</div>
                <pre v-if="log.detail" class="mt-1 text-[11px] font-mono whitespace-pre-wrap" style="color: var(--text-secondary);">{{ log.detail }}</pre>
              </div>
              <p v-if="!filteredLogs.length" class="text-[12px] text-meta">No logs match this step.</p>
            </div>

            <div v-else class="space-y-2">
              <div
                v-for="(review, idx) in selectedStep.reviewHistory || []"
                :key="idx"
                class="rounded-lg p-3"
                style="background: var(--surface-base); border: 1px solid var(--border-subtle);"
              >
                <div class="text-[12px] font-medium" style="color: var(--text-primary);">
                  Cycle {{ review.cycle }} · {{ review.verdict.replace('_', ' ') }} · {{ review.reviewer }}
                </div>
                <div class="text-[10px] font-mono text-meta mt-0.5">{{ review.reviewedAt ? new Date(review.reviewedAt).toLocaleString() : '' }}</div>
                <p v-if="review.feedback" class="text-[12px] mt-2 whitespace-pre-wrap" style="color: var(--text-secondary);">{{ review.feedback }}</p>
              </div>
              <p v-if="!(selectedStep.reviewHistory || []).length" class="text-[12px] text-meta">No review records for this step.</p>
            </div>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>
