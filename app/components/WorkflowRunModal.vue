<script setup lang="ts">
import type { ClaudeDesktopProject, Workflow, WorkflowAutomationOverride, WorkflowPreflightIssue, WorkflowRunOptions } from '~/types'
import { hasBlockingIssues } from '~/utils/workflowOps'
import { hasParallelBranches, resolvedLinks } from '~/utils/workflowGraph'

const props = defineProps<{
  open: boolean
  workflow?: Workflow | null
  issues?: WorkflowPreflightIssue[]
  initialPrompt?: string
  initialProjectDir?: string
  initialJiraIssueKey?: string
  initialAutomation?: WorkflowAutomationOverride
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  start: [prompt: string, options: WorkflowRunOptions]
}>()

const { workingDir } = useWorkingDir()
const prompt = ref('')
const projectDir = ref('')
const claudeProjectId = ref('')
const projectFolders = ref<string[]>([])
const claudeProjectName = ref('')
const jiraIssueKey = ref('')
const automationOverride = ref<WorkflowAutomationOverride>('workflow')
const startAtStepId = ref('')
const projects = ref<Array<{ name: string; path: string }>>([])
const blocking = computed(() => hasBlockingIssues(props.issues || []))

async function loadProjects() {
  try {
    const res = await $fetch<any[]>('/api/projects')
    projects.value = (res || [])
      .map(p => ({ name: p.displayName || p.name || p.path, path: p.fullPath || p.path }))
      .filter(p => p.path)
  } catch {
    // Non-critical
  }
}

const enabledSteps = computed(() => (props.workflow?.steps || []).filter(s => s.enabled !== false))
const autoStepsCount = computed(() => enabledSteps.value.filter(s => s.pause === 'never' && (!s.review?.enabled || s.review.mode === 'agent')).length)
const reviewGatesCount = computed(() => enabledSteps.value.filter(s => s.review?.enabled).length)
const jiraEnabled = computed(() => Boolean(props.workflow?.projectConfig?.jira?.enabled))
const parallelRun = computed(() => {
  if (!props.workflow) return false
  return hasParallelBranches(resolvedLinks(props.workflow.steps, props.workflow.edges))
})

function onClaudeProject(project: ClaudeDesktopProject, folderPath?: string) {
  claudeProjectId.value = project.id
  claudeProjectName.value = project.name
  projectFolders.value = project.folders.map(folder => folder.path)
  if (folderPath) projectDir.value = folderPath
}

function onStart() {
  if (!prompt.value.trim() || blocking.value) return
  emit('start', prompt.value.trim(), {
    projectDir: projectDir.value.trim() || undefined,
    jiraIssueKey: jiraIssueKey.value.trim() || undefined,
    automationOverride: automationOverride.value,
    ...(claudeProjectId.value ? { claudeProjectId: claudeProjectId.value } : {}),
    ...(claudeProjectName.value ? { projectName: claudeProjectName.value } : {}),
    ...(projectFolders.value.length ? { projectFolders: [...projectFolders.value] } : {}),
    ...(startAtStepId.value ? { startAtStepId: startAtStepId.value } : {}),
  })
  prompt.value = ''
}

function onCancel() {
  emit('update:open', false)
  prompt.value = ''
}

watch(() => props.open, (val) => {
  if (val) {
    prompt.value = props.initialPrompt || ''
    projectDir.value = props.initialProjectDir || props.workflow?.projectConfig?.projectDir || workingDir.value || ''
    claudeProjectId.value = props.workflow?.projectConfig?.claudeProjectId || ''
    projectFolders.value = props.workflow?.projectConfig?.projectFolders ? [...props.workflow.projectConfig.projectFolders] : []
    claudeProjectName.value = props.workflow?.projectConfig?.projectName || ''
    jiraIssueKey.value = props.initialJiraIssueKey || props.workflow?.projectConfig?.jira?.defaultIssueKey || ''
    automationOverride.value = props.initialAutomation || 'workflow'
    startAtStepId.value = ''
    if (!projects.value.length) void loadProjects()
  }
})
</script>

<template>
  <UModal :open="open" @update:open="emit('update:open', $event)">
    <template #content>
      <div class="p-6 space-y-4 bg-overlay">
        <h3 class="text-page-title">Run Workflow</h3>
        <p class="text-[12px] text-label">
          Configure the target project, Jira ticket, and automation mode for this run.
        </p>

        <div
          v-if="issues?.length"
          class="rounded-lg px-3 py-2 space-y-1"
          :style="blocking
            ? 'background: rgba(248, 113, 113, 0.06); border: 1px solid rgba(248, 113, 113, 0.12);'
            : 'background: rgba(229, 169, 62, 0.06); border: 1px solid rgba(229, 169, 62, 0.16);'"
        >
          <div class="text-[11px] font-medium" :style="{ color: blocking ? 'var(--error)' : 'var(--accent)' }">
            {{ blocking ? 'Fix these before starting' : 'Preflight warnings' }}
          </div>
          <p v-for="(issue, idx) in issues" :key="idx" class="text-[11px]" style="color: var(--text-secondary);">
            {{ issue.severity === 'error' ? 'Error' : 'Warning' }} · {{ issue.message }}
          </p>
        </div>

        <div
          v-if="workflow"
          class="rounded-lg px-3 py-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]"
          style="background: var(--surface-base); border: 1px solid var(--border-subtle); color: var(--text-tertiary);"
        >
          <span><strong style="color: var(--text-primary);">{{ enabledSteps.length }}</strong> active steps</span>
          <span><strong style="color: var(--success, #22c55e);">{{ autoStepsCount }}</strong> automated</span>
          <span><strong style="color: var(--accent);">{{ reviewGatesCount }}</strong> review gates</span>
          <span v-if="parallelRun"><strong style="color: var(--accent);">Parallel</strong> branches</span>
          <span v-if="jiraEnabled">
            Jira: <strong style="color: var(--text-primary);">{{ workflow.projectConfig?.jira?.mcpServer || 'MCP / skill' }}</strong>
          </span>
        </div>

        <form @submit.prevent="onStart">
          <div class="space-y-3.5">
            <div class="field-group">
              <label class="field-label">Initial prompt / task brief</label>
              <textarea
                v-model="prompt"
                placeholder="e.g., Implement VE-2354: add project-level rate limiting with tests and docs"
                rows="3"
                class="field-input w-full resize-none"
              />
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div class="field-group">
                <label class="field-label">
                  Jira ticket key
                  <span class="text-[10px] font-normal ml-1" style="color: var(--text-disabled);">optional</span>
                </label>
                <input
                  v-model="jiraIssueKey"
                  :placeholder="workflow?.projectConfig?.jira?.projectKey ? `${workflow.projectConfig.jira.projectKey}-123` : 'e.g., VE-2354'"
                  class="field-input w-full font-mono text-[12px]"
                />
              </div>

              <div class="field-group">
                <label class="field-label">Automation mode</label>
                <select v-model="automationOverride" class="field-input w-full text-[12px]">
                  <option value="workflow">Use per-step settings</option>
                  <option value="auto-except-gates">Auto-run except human review gates</option>
                  <option value="step-by-step">Pause after every step</option>
                </select>
              </div>
            </div>

            <div class="field-group">
              <label class="field-label">Start from step</label>
              <select v-model="startAtStepId" class="field-input w-full text-[12px]">
                <option value="">First enabled step</option>
                <option v-for="step in enabledSteps" :key="step.id" :value="step.id">
                  {{ step.label }}
                </option>
              </select>
              <span class="field-hint">Ancestors of the chosen step are marked skipped. Parallel siblings stay ready when their inputs are already available.</span>
            </div>

            <div class="field-group">
              <label class="field-label">
                Project folder
                <span class="text-[10px] font-normal ml-1" style="color: var(--text-disabled);">optional</span>
              </label>
              <div class="flex gap-2">
                <input
                  v-model="projectDir"
                  placeholder="/Users/you/projects/my-app"
                  class="field-input flex-1 min-w-0"
                />
                <FolderPickButton prompt="Select the project folder" @pick="projectDir = $event" />
              </div>
              <div class="mt-2">
                <ClaudeProjectPicker
                  :selected-project-id="claudeProjectId"
                  :selected-dir="projectDir"
                  @select="onClaudeProject"
                />
              </div>
              <div v-if="projects.length" class="mt-1.5">
                <select
                  class="field-input w-full text-[11px]"
                  :value="''"
                  @change="($event.target as HTMLSelectElement).value && (projectDir = ($event.target as HTMLSelectElement).value)"
                >
                  <option value="">Or pick a recent folder...</option>
                  <option v-for="proj in projects" :key="proj.path" :value="proj.path">
                    {{ proj.name }} ({{ proj.path }})
                  </option>
                </select>
              </div>
              <span class="field-hint">
                Agents execute tools, skills, tests, and git commands inside this folder.
                <template v-if="claudeProjectId"> A selected Claude project also opens its other folders, memory, chats, and local project files.</template>
                <template v-if="parallelRun"> Independent branches run at the same time in this folder.</template>
              </span>
            </div>
          </div>
          <div class="flex justify-end gap-2 pt-4">
            <UButton label="Cancel" variant="ghost" color="neutral" size="sm" @click="onCancel" />
            <UButton type="submit" label="Start Run" icon="i-lucide-play" size="sm" :disabled="!prompt.trim() || blocking" />
          </div>
        </form>
      </div>
    </template>
  </UModal>
</template>
