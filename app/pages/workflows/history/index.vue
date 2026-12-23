<script setup lang="ts">
import type { WorkflowRunStatus, WorkflowRunSummary } from '~/types'
import { runNeedsAttention } from '~/utils/workflowOps'

const route = useRoute()
const router = useRouter()
const toast = useToast()
const { listAll, listForWorkflow, remove, update } = useWorkflowRuns()
const { workflows, fetchAll } = useWorkflows()

const loading = ref(true)
const error = ref<string | null>(null)
const runs = ref<WorkflowRunSummary[]>([])
const searchQuery = ref('')
const statusFilter = ref<'all' | WorkflowRunStatus>('all')
const workflowFilter = ref(typeof route.query.workflow === 'string' ? route.query.workflow : '')
const attentionOnly = ref(route.query.attention === '1')

const STATUS_OPTIONS: { value: 'all' | WorkflowRunStatus; label: string }[] = [
  { value: 'all', label: 'All statuses' },
  { value: 'running', label: 'Running' },
  { value: 'paused', label: 'Paused' },
  { value: 'completed', label: 'Completed' },
  { value: 'failed', label: 'Failed' },
  { value: 'cancelled', label: 'Cancelled' },
]

const statusStyle: Record<WorkflowRunStatus, { color: string; bg: string }> = {
  running: { color: 'var(--accent)', bg: 'rgba(229, 169, 62, 0.12)' },
  paused: { color: 'var(--accent)', bg: 'rgba(229, 169, 62, 0.12)' },
  completed: { color: 'var(--success, #22c55e)', bg: 'rgba(34, 197, 94, 0.12)' },
  failed: { color: 'var(--error)', bg: 'rgba(248, 113, 113, 0.12)' },
  cancelled: { color: 'var(--text-disabled)', bg: 'var(--surface-raised)' },
}

async function loadRuns() {
  loading.value = true
  error.value = null
  try {
    runs.value = workflowFilter.value
      ? await listForWorkflow(workflowFilter.value)
      : await listAll(100)
  } catch (e: any) {
    error.value = e.data?.message || e.message || 'Failed to load run history'
  } finally {
    loading.value = false
  }
}

onMounted(async () => {
  await Promise.all([fetchAll(), loadRuns()])
})

watch(workflowFilter, async (slug) => {
  await router.replace({ query: slug ? { workflow: slug } : {} })
  await loadRuns()
})

const filteredRuns = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  return runs.value.filter((run) => {
    if (statusFilter.value !== 'all' && run.status !== statusFilter.value) return false
    if (attentionOnly.value && !runNeedsAttention(run)) return false
    if (!q) return true
    return [
      run.workflowName,
      run.workflowSlug,
      run.initialPrompt,
      run.jiraIssueKey,
      run.projectDir,
      run.id,
    ].some(value => value?.toLowerCase().includes(q))
  })
})

function formatWhen(iso: string) {
  return new Date(iso).toLocaleString()
}

function formatDuration(ms?: number) {
  if (!ms) return '—'
  if (ms < 1000) return `${ms}ms`
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${seconds}s`
  const mins = Math.floor(seconds / 60)
  return `${mins}m ${seconds % 60}s`
}

async function togglePin(run: WorkflowRunSummary) {
  try {
    const updated = await update(run.workflowSlug, run.id, { pinned: !run.pinned })
    run.pinned = updated.pinned
    runs.value = [...runs.value].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)))
  } catch (e: any) {
    toast.add({ title: 'Could not update pin', description: e.data?.message || e.message, color: 'error' })
  }
}

async function deleteRun(run: WorkflowRunSummary) {
  try {
    await remove(run.workflowSlug, run.id)
    runs.value = runs.value.filter(item => !(item.id === run.id && item.workflowSlug === run.workflowSlug))
    toast.add({ title: 'Run deleted', color: 'success' })
  } catch (e: any) {
    toast.add({ title: 'Failed to delete run', description: e.data?.message || e.message, color: 'error' })
  }
}
</script>

<template>
  <div>
    <PageHeader title="Workflow Run History" back-to="/workflows" back-label="Back to workflows">
      <template #trailing>
        <span class="text-[12px] text-meta">{{ filteredRuns.length }}</span>
      </template>
      <template #right>
        <UButton label="Refresh" icon="i-lucide-refresh-cw" size="sm" variant="ghost" :loading="loading" @click="loadRuns" />
      </template>
    </PageHeader>

    <div class="px-6 py-4 space-y-4">
      <p class="text-[13px] leading-relaxed text-label">
        Every workflow run is saved with its prompt, project, Jira ticket, step outputs, tool calls, review verdicts, and logs.
      </p>

      <div class="flex flex-wrap items-center gap-2">
        <input v-model="searchQuery" placeholder="Search prompt, ticket, project, or run id..." class="field-search max-w-sm" />
        <select v-model="workflowFilter" class="field-input text-[12px]">
          <option value="">All workflows</option>
          <option v-for="workflow in workflows" :key="workflow.slug" :value="workflow.slug">
            {{ workflow.name }}
          </option>
        </select>
        <select v-model="statusFilter" class="field-input text-[12px]">
          <option v-for="option in STATUS_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
        </select>
        <button
          type="button"
          class="text-[12px] px-2.5 py-1.5 rounded-md"
          :style="attentionOnly
            ? 'background: var(--accent-muted); color: var(--text-primary);'
            : 'color: var(--text-tertiary); border: 1px solid var(--border-subtle);'"
          @click="attentionOnly = !attentionOnly"
        >
          Needs you
        </button>
      </div>

      <div
        v-if="error"
        class="rounded-xl px-4 py-3 flex items-start gap-3"
        style="background: rgba(248, 113, 113, 0.06); border: 1px solid rgba(248, 113, 113, 0.12);"
      >
        <UIcon name="i-lucide-alert-circle" class="size-4 shrink-0 mt-0.5" style="color: var(--error);" />
        <span class="text-[12px]" style="color: var(--error);">{{ error }}</span>
      </div>

      <div v-if="loading" class="grid grid-cols-1 gap-3">
        <SkeletonCard v-for="i in 4" :key="i" />
      </div>

      <div v-else-if="!filteredRuns.length" class="rounded-xl px-4 py-12 text-center" style="border: 1px dashed var(--border-subtle);">
        <UIcon name="i-lucide-history" class="size-8 mx-auto mb-3" style="color: var(--text-disabled);" />
        <p class="text-[13px] text-label">No workflow runs yet. Start a workflow and the run will appear here.</p>
      </div>

      <div v-else class="space-y-2">
        <NuxtLink
          v-for="run in filteredRuns"
          :key="`${run.workflowSlug}-${run.id}`"
          :to="`/workflows/history/${run.workflowSlug}/${run.id}`"
          class="block rounded-xl p-4 hover-lift focus-ring"
          style="background: var(--surface-raised); border: 1px solid var(--border-subtle);"
        >
          <div class="flex items-start gap-3">
            <div class="flex-1 min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-[13px] font-medium truncate" style="color: var(--text-primary);">{{ run.workflowName }}</span>
                <UIcon v-if="run.pinned" name="i-lucide-pin" class="size-3" style="color: var(--accent);" />
                <span
                  class="text-[10px] font-mono px-1.5 py-0.5 rounded-full uppercase"
                  :style="{ color: statusStyle[run.status].color, background: statusStyle[run.status].bg }"
                >
                  {{ run.status }}
                </span>
                <span v-if="run.jiraIssueKey" class="text-[10px] font-mono px-1.5 py-0.5 rounded" style="background: rgba(59, 130, 246, 0.12); color: #60a5fa;">
                  {{ run.jiraIssueKey }}
                </span>
              </div>
              <p class="text-[12px] mt-1 line-clamp-2" style="color: var(--text-secondary);">{{ run.initialPrompt }}</p>
              <div class="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 text-[10px] font-mono" style="color: var(--text-disabled);">
                <span>{{ formatWhen(run.startedAt) }}</span>
                <span>{{ formatDuration(run.durationMs) }}</span>
                <span>{{ run.stepCounts.completed }}/{{ run.stepCounts.total }} steps</span>
                <span v-if="run.stepCounts.failed">{{ run.stepCounts.failed }} failed</span>
                <span v-if="run.reviewSummary.approved">{{ run.reviewSummary.approved }} approved</span>
                <span v-if="run.reviewSummary.changesRequested">{{ run.reviewSummary.changesRequested }} rework</span>
                <span v-if="run.totalToolCalls">{{ run.totalToolCalls }} tool calls</span>
                <span v-if="run.projectDir" class="truncate max-w-[240px]">{{ run.projectDir }}</span>
              </div>
            </div>
            <div class="flex items-center gap-1" @click.prevent>
              <button
                type="button"
                class="p-1 rounded-md hover-bg"
                :aria-label="run.pinned ? 'Unpin run' : 'Pin run'"
                @click="togglePin(run)"
              >
                <UIcon :name="run.pinned ? 'i-lucide-pin-off' : 'i-lucide-pin'" class="size-3.5 text-meta" />
              </button>
              <DeleteButton
                :label="run.id"
                kind="workflow run"
                detail="will be removed from run history. The workflow itself stays."
                :action="() => deleteRun(run)"
              />
            </div>
          </div>
        </NuxtLink>
      </div>
    </div>
  </div>
</template>
