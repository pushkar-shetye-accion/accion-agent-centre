<script setup lang="ts">
import { MarkerType, SelectionMode, VueFlow } from '@vue-flow/core'
import { Controls } from '@vue-flow/controls'
import { MiniMap } from '@vue-flow/minimap'
import '@vue-flow/core/dist/style.css'
import '@vue-flow/controls/dist/style.css'
import '@vue-flow/minimap/dist/style.css'
import type { Connection, EdgeUpdateEvent, NodeChange, NodeDragEvent, NodeMouseEvent } from '@vue-flow/core'
import type {
  AgentModel,
  JiraMcpStatus,
  ReviewVerdict,
  Workflow,
  WorkflowEdge,
  WorkflowInputMode,
  ClaudeDesktopProject,
  WorkflowProjectConfig,
  WorkflowReviewMode,
  WorkflowReviewPolicy,
  WorkflowAutomationOverride,
  WorkflowRunOptions,
  WorkflowStep,
  WorkflowStepReview,
} from '~/types'
import { hasBlockingIssues, validateWorkflow } from '~/utils/workflowOps'
import { getAgentColor } from '~/utils/colors'
import { MODEL_IDS, MODEL_OPTIONS_COMPACT } from '~/utils/models'
import { hasParallelBranches, isParallelBranch, orderByEdges, sequentialLinks } from '~/utils/workflowGraph'

definePageMeta({
  key: route => route.fullPath,
})

const INPUT_MODES: { value: WorkflowInputMode; label: string }[] = [
  { value: 'incoming', label: 'Incoming results' },
  { value: 'prompt', label: 'Original prompt' },
  { value: 'both', label: 'Prompt and results' },
  { value: 'instructions', label: 'Instructions only' },
]

const REVIEW_MODES: { value: WorkflowReviewMode; label: string }[] = [
  { value: 'human', label: 'Human sign-off' },
  { value: 'both', label: 'Agent review + Human sign-off' },
  { value: 'agent', label: 'Agent automated gate (auto-rework)' },
]

interface StepNodeData {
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

interface StepNode {
  id: string
  type: string
  position: { x: number; y: number }
  data: StepNodeData
  selected?: boolean
}

interface FlowEdge {
  id: string
  source: string
  target: string
  animated?: boolean
  style?: Record<string, string>
  markerEnd?: { type: MarkerType; color: string }
}

const route = useRoute()
const router = useRouter()
const toast = useToast()
const slug = route.params.slug as string
const { fetchOne, update, remove, create } = useWorkflows()
const { fetchOne: fetchRun } = useWorkflowRuns()
const { agents } = useAgents()
const rerunPrompt = ref('')
const rerunProjectDir = ref('')
const rerunJiraIssueKey = ref('')
const rerunAutomation = ref<WorkflowAutomationOverride | undefined>()
const { skills: allSkills, fetchAll: fetchSkills } = useSkills()
const {
  steps: execSteps,
  isRunning,
  isPaused,
  pausedReason,
  isComplete,
  currentStepIndex,
  currentRunId,
  runningCount,
  nextReadyLabels,
  run,
  restoreRun,
  retryCurrentStep,
  skipCurrentStep,
  continueWorkflow,
  continueWith,
  respondToStep,
  approveReview,
  requestChanges,
  stop,
} = useWorkflowExecution()

const workflow = ref<Workflow | null>(null)
const workflowSteps = ref<WorkflowStep[]>([])
const flowNodes = ref<StepNode[]>([])
const flowEdges = ref<FlowEdge[]>([])
const name = ref('')
const description = ref('')
const saving = ref(false)
const showRunModal = ref(false)
const showAgentPicker = ref(false)
const paletteSearch = ref('')
const skillSearch = ref('')
const editingName = ref(false)
const editingDescription = ref(false)
const pauseBetweenSteps = ref(true)
const defaultInput = ref<WorkflowInputMode>('incoming')
const workflowTab = ref<'project' | 'automation'>('project')

// Project & Jira configuration state
const projectDir = ref('')
const projectName = ref('')
const claudeProjectId = ref('')
const projectFolders = ref<string[]>([])
const baseBranch = ref('main')
const testCommand = ref('')
const lintCommand = ref('')
const jiraEnabled = ref(false)
const jiraMcpServer = ref('')
const jiraProjectKey = ref('')
const jiraDefaultIssueKey = ref('')
const jiraConfirmWrites = ref(true)

// Review policy state
const reviewDefaultMode = ref<WorkflowReviewMode>('both')
const reviewMaxReworkCycles = ref(2)
const reviewStrictGates = ref(true)

// Discovery data
const jiraStatus = ref<JiraMcpStatus | null>(null)
const checkingJira = ref(false)
const knownProjects = ref<Array<{ name: string; path: string }>>([])

const selectedId = ref<string | null>(null)
const selectedIds = ref<string[]>([])
const logSteps = ref<WorkflowStep[]>([])
const canvasEl = ref<HTMLElement | null>(null)
const flowRef = ref<{
  fitView?: (opts?: { padding?: number; duration?: number }) => void
} | null>(null)
let canvasObserver: ResizeObserver | null = null
let fitTimer: ReturnType<typeof setTimeout> | null = null

function fitGraph() {
  if (!import.meta.client || !workflowSteps.value.length) return
  if (fitTimer) clearTimeout(fitTimer)
  fitTimer = setTimeout(() => {
    fitTimer = null
    requestAnimationFrame(() => {
      void flowRef.value?.fitView?.({ padding: 0.12, duration: 160, maxZoom: 1 })
    })
  }, 60)
}

function decorateEdge(edge: WorkflowEdge): FlowEdge {
  return {
    id: edge.id,
    source: edge.source,
    target: edge.target,
    animated: true,
    style: { strokeDasharray: '5 5', stroke: 'var(--accent)' },
    markerEnd: { type: MarkerType.ArrowClosed, color: 'var(--accent)' },
  }
}

function agentMeta(agentSlug: string) {
  const agent = agents.value.find(item => item.slug === agentSlug)
  return {
    agentColor: agent?.frontmatter.color,
    agentModel: agent?.frontmatter.model,
  }
}

function makeNode(step: WorkflowStep, index: number): StepNode {
  return {
    id: step.id,
    type: 'workflow',
    position: step.position ?? { x: index * 240, y: 80 },
    data: {
      label: step.label,
      agentSlug: step.agentSlug,
      ...agentMeta(step.agentSlug),
      stepNumber: index + 1,
      phase: step.phase,
      prompt: step.prompt,
      skills: step.skills,
      enabled: step.enabled,
      pause: step.pause,
      review: step.review,
      agentModel: step.model || agentMeta(step.agentSlug).agentModel,
      parallel: false,
    },
  }
}

function loadGraph(data: Workflow) {
  workflowSteps.value = data.steps.map(step => ({
    ...step,
    ...(step.skills ? { skills: [...step.skills] } : {}),
    ...(step.review ? { review: { ...step.review, ...(step.review.criteria ? { criteria: [...step.review.criteria] } : {}) } } : {}),
  }))
  flowNodes.value = workflowSteps.value.map((step, index) => makeNode(step, index))
  const links = data.edges !== undefined
    ? data.edges
    : sequentialLinks(workflowSteps.value).map((link, index) => ({
        id: `e-${link.source}-${link.target}-${index}`,
        ...link,
      }))
  flowEdges.value = links.map(decorateEdge)
}

function loadProjectAndReviewConfig(data: Workflow) {
  const pc = data.projectConfig
  projectDir.value = pc?.projectDir || ''
  projectName.value = pc?.projectName || ''
  claudeProjectId.value = pc?.claudeProjectId || ''
  projectFolders.value = pc?.projectFolders ? [...pc.projectFolders] : []
  baseBranch.value = pc?.baseBranch || 'main'
  testCommand.value = pc?.testCommand || ''
  lintCommand.value = pc?.lintCommand || ''
  jiraEnabled.value = Boolean(pc?.jira?.enabled)
  jiraMcpServer.value = pc?.jira?.mcpServer || ''
  jiraProjectKey.value = pc?.jira?.projectKey || ''
  jiraDefaultIssueKey.value = pc?.jira?.defaultIssueKey || ''
  jiraConfirmWrites.value = pc?.jira?.confirmWrites !== false

  const rp = data.reviewPolicy
  reviewDefaultMode.value = rp?.defaultMode || 'both'
  reviewMaxReworkCycles.value = rp?.maxReworkCycles ?? 2
  reviewStrictGates.value = rp?.strictGates !== false
}

async function fetchJiraStatus(refresh = false) {
  checkingJira.value = true
  try {
    const res = await $fetch<JiraMcpStatus>('/api/mcp/jira-status', {
      query: {
        ...(projectDir.value ? { workingDir: projectDir.value } : {}),
        ...(refresh ? { refresh: '1' } : {}),
      },
    })
    jiraStatus.value = res
    if (jiraEnabled.value && !jiraMcpServer.value && res.preferredMcpServer) {
      jiraMcpServer.value = res.preferredMcpServer
    }
  } catch {
    // Non-critical
  } finally {
    checkingJira.value = false
  }
}

async function loadKnownProjects() {
  try {
    const res = await $fetch<any[]>('/api/projects')
    knownProjects.value = (res || [])
      .map(p => ({ name: p.displayName || p.name || p.path, path: p.fullPath || p.path }))
      .filter(p => p.path)
  } catch {
    // Non-critical
  }
}

onMounted(async () => {
  try {
    const data = await fetchOne(slug)
    workflow.value = data
    name.value = data.name
    description.value = data.description
    pauseBetweenSteps.value = data.pauseBetweenSteps !== false
    defaultInput.value = data.defaultInput || 'incoming'
    loadProjectAndReviewConfig(data)
    loadGraph(data)
    void Promise.all([
      allSkills.value.length ? Promise.resolve() : fetchSkills(),
      fetchJiraStatus(false),
      loadKnownProjects(),
    ])
    await nextTick()
    fitGraph()
    if (canvasEl.value && typeof ResizeObserver !== 'undefined') {
      canvasObserver = new ResizeObserver(() => fitGraph())
      canvasObserver.observe(canvasEl.value)
    }
    window.addEventListener('resize', fitGraph)
    await applyRunQuery()
  } catch {
    toast.add({ title: 'Workflow not found', color: 'error' })
    router.push('/workflows')
  }
})

async function applyRunQuery() {
  if (!workflow.value) return
  const resumeId = typeof route.query.resume === 'string' ? route.query.resume : ''
  const rerunId = typeof route.query.rerun === 'string' ? route.query.rerun : ''
  const runId = resumeId || rerunId
  if (!runId) return
  try {
    const saved = await fetchRun(slug, runId)
    if (resumeId) {
      const ordered = runSteps.value
      logSteps.value = ordered
      await restoreRun({ ...workflow.value, steps: ordered, edges: persistedEdges.value }, saved)
      toast.add({ title: 'Run restored', description: 'Continue, retry, or review from the saved state.', color: 'success' })
    } else {
      rerunPrompt.value = saved.initialPrompt
      rerunProjectDir.value = saved.projectDir || ''
      rerunJiraIssueKey.value = saved.jiraIssueKey || ''
      rerunAutomation.value = saved.automationOverride
      showRunModal.value = true
    }
  } catch (e: any) {
    toast.add({ title: 'Could not load that run', description: e.data?.message || e.message, color: 'error' })
  }
}

async function cloneCurrentWorkflow() {
  if (!workflow.value) return
  try {
    const created = await create({
      name: `${name.value || workflow.value.name} copy`,
      description: description.value,
      steps: stepsForSave(),
      edges: persistedEdges.value,
      pauseBetweenSteps: pauseBetweenSteps.value,
      defaultInput: defaultInput.value,
      projectConfig: buildProjectConfig(),
      reviewPolicy: buildReviewPolicy(),
    })
    toast.add({ title: 'Workflow cloned', color: 'success' })
    await router.push(`/workflows/${created.slug}`)
  } catch (e: any) {
    toast.add({ title: 'Could not clone workflow', description: e.data?.message || e.message, color: 'error' })
  }
}

const persistedEdges = computed<WorkflowEdge[]>(() =>
  flowEdges.value.map(edge => ({ id: edge.id, source: edge.source, target: edge.target })),
)

const runSteps = computed(() => orderByEdges(workflowSteps.value, persistedEdges.value))

const selectedStep = computed(() => workflowSteps.value.find(step => step.id === selectedId.value) || null)

const preflightIssues = computed(() => validateWorkflow({
  steps: workflowSteps.value,
  edges: persistedEdges.value,
}, agents.value))
const canRun = computed(() => workflowSteps.value.length > 0 && !isRunning.value && !hasBlockingIssues(preflightIssues.value))
const canRetryFailed = computed(() =>
  !isRunning.value && !isPaused.value && !isComplete.value && execSteps.value.some(step => step.status === 'failed'),
)

const filteredAgents = computed(() => {
  if (!paletteSearch.value) return agents.value
  const q = paletteSearch.value.toLowerCase()
  return agents.value.filter(agent =>
    agent.frontmatter.name.toLowerCase().includes(q) ||
    agent.slug.toLowerCase().includes(q),
  )
})

const availableSkillsToAdd = computed(() => {
  const attached = new Set(selectedStep.value?.skills || [])
  const q = skillSearch.value.trim().toLowerCase()
  return allSkills.value
    .filter(s => !attached.has(s.slug))
    .filter(s => !q || s.slug.toLowerCase().includes(q) || s.frontmatter.name?.toLowerCase().includes(q))
    .slice(0, 20)
})

const allCompleted = computed(() =>
  execSteps.value.length > 0 && execSteps.value.every(step => step.status === 'completed' || step.status === 'failed' || step.status === 'skipped') && !isRunning.value,
)

function buildProjectConfig(): WorkflowProjectConfig | undefined {
  const pc: WorkflowProjectConfig = {}
  if (projectDir.value.trim()) pc.projectDir = projectDir.value.trim()
  if (projectName.value.trim()) pc.projectName = projectName.value.trim()
  if (claudeProjectId.value.trim()) pc.claudeProjectId = claudeProjectId.value.trim()
  if (projectFolders.value.length) pc.projectFolders = [...projectFolders.value]
  if (baseBranch.value.trim()) pc.baseBranch = baseBranch.value.trim()
  if (testCommand.value.trim()) pc.testCommand = testCommand.value.trim()
  if (lintCommand.value.trim()) pc.lintCommand = lintCommand.value.trim()
  if (jiraEnabled.value || jiraProjectKey.value.trim() || jiraDefaultIssueKey.value.trim() || jiraMcpServer.value.trim()) {
    pc.jira = {
      enabled: jiraEnabled.value,
      ...(jiraMcpServer.value.trim() ? { mcpServer: jiraMcpServer.value.trim() } : {}),
      ...(jiraProjectKey.value.trim() ? { projectKey: jiraProjectKey.value.trim() } : {}),
      ...(jiraDefaultIssueKey.value.trim() ? { defaultIssueKey: jiraDefaultIssueKey.value.trim() } : {}),
      confirmWrites: jiraConfirmWrites.value,
    }
  }
  return Object.keys(pc).length ? pc : undefined
}

function buildReviewPolicy(): WorkflowReviewPolicy {
  return {
    defaultMode: reviewDefaultMode.value,
    maxReworkCycles: Math.min(5, Math.max(0, Math.round(reviewMaxReworkCycles.value || 0))),
    strictGates: reviewStrictGates.value,
  }
}

const liveWorkflowPreview = computed<Workflow | null>(() => {
  if (!workflow.value) return null
  return {
    ...workflow.value,
    name: name.value,
    description: description.value,
    steps: runSteps.value,
    edges: persistedEdges.value,
    pauseBetweenSteps: pauseBetweenSteps.value,
    defaultInput: defaultInput.value,
    projectConfig: buildProjectConfig(),
    reviewPolicy: buildReviewPolicy(),
  }
})

function refreshNodeMeta() {
  const numbers = new Map(runSteps.value.map((step, index) => [step.id, index + 1]))
  for (const node of flowNodes.value) {
    const step = workflowSteps.value.find(item => item.id === node.id)
    const exec = execSteps.value.find(item => item.stepId === node.id)
    const meta = agentMeta(node.data.agentSlug)
    node.data.stepNumber = numbers.get(node.id) ?? node.data.stepNumber
    node.data.status = exec?.status
    node.data.reviewVerdict = exec?.review?.verdict
    node.data.reworkCount = exec?.reworkCount
    node.data.label = step?.label || node.data.label
    node.data.phase = step?.phase
    node.data.prompt = step?.prompt
    node.data.skills = step?.skills
    node.data.enabled = step?.enabled
    node.data.pause = step?.pause
    node.data.review = step?.review
    node.data.agentColor = meta.agentColor
    node.data.agentModel = step?.model || meta.agentModel
    node.data.parallel = isParallelBranch(node.id, persistedEdges.value)
  }
}

watch(execSteps, refreshNodeMeta, { deep: true })
watch(agents, refreshNodeMeta)
watch(
  () => `${workflowSteps.value.map(step => step.id).join('|')}::${persistedEdges.value.map(edge => `${edge.source}>${edge.target}`).join('|')}`,
  () => {
    refreshNodeMeta()
    nextTick(() => fitGraph())
  },
)

function readMaxTurns(value: number | undefined) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  const turns = Math.min(50, Math.max(1, Math.round(value)))
  return turns === 10 ? undefined : turns
}

function stepsForSave(): WorkflowStep[] {
  return workflowSteps.value.map((step) => {
    const node = flowNodes.value.find(item => item.id === step.id)
    const prompt = step.prompt?.trim()
    const phase = step.phase?.trim()
    const skills = (step.skills || []).map(s => s.trim()).filter(Boolean)
    const position = node
      ? { x: Math.round(node.position.x), y: Math.round(node.position.y) }
      : step.position
    const maxTurns = readMaxTurns(step.maxTurns)
    const review = step.review?.enabled
      ? {
          enabled: true,
          mode: step.review.mode || reviewDefaultMode.value,
          ...(step.review.criteria?.length ? { criteria: step.review.criteria.map(c => c.trim()).filter(Boolean) } : {}),
          ...(step.review.reworkTargetStepId ? { reworkTargetStepId: step.review.reworkTargetStepId } : {}),
          ...(typeof step.review.maxReworkCycles === 'number' ? { maxReworkCycles: Math.min(5, Math.max(0, Math.round(step.review.maxReworkCycles))) } : {}),
        }
      : undefined

    return {
      id: step.id,
      agentSlug: step.agentSlug,
      label: step.label.trim() || step.label,
      ...(phase ? { phase } : {}),
      ...(position ? { position } : {}),
      ...(prompt ? { prompt } : {}),
      ...(skills.length ? { skills } : {}),
      ...(step.input ? { input: step.input } : {}),
      ...(step.pause ? { pause: step.pause } : {}),
      ...(step.onFailure === 'continue' ? { onFailure: 'continue' as const } : {}),
      ...(step.enabled === false ? { enabled: false } : {}),
      ...(step.model ? { model: step.model } : {}),
      ...(maxTurns ? { maxTurns } : {}),
      ...(review ? { review } : {}),
    }
  })
}

function graphPayload() {
  return {
    name: name.value,
    description: description.value,
    steps: stepsForSave(),
    edges: persistedEdges.value,
    pauseBetweenSteps: pauseBetweenSteps.value,
    defaultInput: defaultInput.value,
    projectConfig: buildProjectConfig(),
    reviewPolicy: buildReviewPolicy(),
  }
}

function addStep(agentSlug: string, position?: { x: number; y: number }) {
  const agent = agents.value.find(item => item.slug === agentSlug)
  if (!agent || isRunning.value) return
  const index = workflowSteps.value.length
  const step: WorkflowStep = {
    id: crypto.randomUUID(),
    agentSlug,
    label: agent.frontmatter.name,
    position: position ?? { x: 48 + (index % 4) * 224, y: 48 + Math.floor(index / 4) * 160 },
  }
  workflowSteps.value.push(step)
  flowNodes.value.push(makeNode(step, index))
  selectedId.value = step.id
  showAgentPicker.value = false
  paletteSearch.value = ''
}

function openAgentPicker() {
  if (isRunning.value) return
  paletteSearch.value = ''
  showAgentPicker.value = true
}

function duplicateStep(stepId: string) {
  if (isRunning.value) return
  const saved = stepsForSave().find(item => item.id === stepId)
  if (!saved) return
  const copy: WorkflowStep = {
    ...saved,
    id: crypto.randomUUID(),
    label: `${saved.label} copy`,
    position: {
      x: Math.round((saved.position?.x ?? 48) + 32),
      y: Math.round((saved.position?.y ?? 48) + 32),
    },
  }
  workflowSteps.value.push(copy)
  flowNodes.value.push(makeNode(copy, workflowSteps.value.length - 1))
  selectedId.value = copy.id
}

function removeStep(stepId: string) {
  if (isRunning.value) return
  workflowSteps.value = workflowSteps.value.filter(step => step.id !== stepId)
  flowNodes.value = flowNodes.value.filter(node => node.id !== stepId)
  flowEdges.value = flowEdges.value.filter(edge => edge.source !== stepId && edge.target !== stepId)
  if (selectedId.value === stepId) selectedId.value = null
}

function selectedNodeIds() {
  return flowNodes.value.filter(node => node.selected).map(node => node.id)
}

function syncInspectorFromSelection() {
  const ids = selectedNodeIds()
  selectedIds.value = ids
  selectedId.value = ids.length === 1 ? ids[0] : ids.length > 1 ? null : selectedId.value
  if (!ids.length) selectedId.value = null
}

function persistNodePositions(nodes: Array<{ id: string; position: { x: number; y: number } }>) {
  for (const node of nodes) {
    const step = workflowSteps.value.find(item => item.id === node.id)
    if (step) step.position = { x: node.position.x, y: node.position.y }
  }
}

function onNodesChange(changes: NodeChange[]) {
  const removed = new Set<string>()
  let selectionChanged = false
  for (const change of changes) {
    if (change.type === 'remove') removed.add(change.id)
    if (change.type === 'select') selectionChanged = true
  }
  if (removed.size) {
    workflowSteps.value = workflowSteps.value.filter(step => !removed.has(step.id))
    flowEdges.value = flowEdges.value.filter(edge => !removed.has(edge.source) && !removed.has(edge.target))
    if (selectedId.value && removed.has(selectedId.value)) selectedId.value = null
    selectedIds.value = selectedIds.value.filter(id => !removed.has(id))
  }
  if (selectionChanged) nextTick(syncInspectorFromSelection)
}

function onNodeDragStop({ node, nodes }: NodeDragEvent) {
  persistNodePositions(nodes?.length ? nodes : [node])
}

function removeSelectedSteps() {
  if (isRunning.value) return
  const ids = new Set(selectedIds.value)
  if (!ids.size) return
  workflowSteps.value = workflowSteps.value.filter(step => !ids.has(step.id))
  flowNodes.value = flowNodes.value.filter(node => !ids.has(node.id))
  flowEdges.value = flowEdges.value.filter(edge => !ids.has(edge.source) && !ids.has(edge.target))
  selectedIds.value = []
  selectedId.value = null
}

function onConnect(connection: Connection) {
  if (isRunning.value) return
  if (!connection.source || !connection.target || connection.source === connection.target) return
  const exists = flowEdges.value.some(edge => edge.source === connection.source && edge.target === connection.target)
  if (exists) return
  flowEdges.value.push(decorateEdge({
    id: `e-${connection.source}-${connection.target}-${crypto.randomUUID().slice(0, 6)}`,
    source: connection.source,
    target: connection.target,
  }))
}

function onEdgeUpdate({ edge, connection }: EdgeUpdateEvent) {
  if (isRunning.value) return
  if (!connection.source || !connection.target || connection.source === connection.target) return
  const duplicate = flowEdges.value.some(item => item.id !== edge.id && item.source === connection.source && item.target === connection.target)
  if (duplicate) return
  const index = flowEdges.value.findIndex(item => item.id === edge.id)
  if (index < 0) return
  flowEdges.value[index] = decorateEdge({
    id: edge.id,
    source: connection.source,
    target: connection.target,
  })
}

function onNodeClick({ node }: NodeMouseEvent) {
  selectedId.value = node.id
  selectedIds.value = [node.id]
  skillSearch.value = ''
}

function onPaneClick() {
  for (const node of flowNodes.value) node.selected = false
  selectedId.value = null
  selectedIds.value = []
}

function syncStepNode(step: WorkflowStep) {
  const node = flowNodes.value.find(item => item.id === step.id)
  if (!node) return
  node.data.label = step.label
  node.data.phase = step.phase
  node.data.prompt = step.prompt
  node.data.skills = step.skills
  node.data.enabled = step.enabled
  node.data.pause = step.pause
  node.data.review = step.review
  node.data.agentModel = step.model || agentMeta(step.agentSlug).agentModel
}

function syncSelectedNode() {
  if (selectedStep.value) syncStepNode(selectedStep.value)
}

function setStepField(field: 'input' | 'pause' | 'onFailure' | 'model', value: string) {
  const step = selectedStep.value
  if (!step) return
  if (field === 'model') {
    step.model = MODEL_IDS.includes(value as AgentModel) ? value as AgentModel : undefined
  } else if (!value) {
    step[field] = undefined
  } else if (field === 'input') {
    step.input = value as WorkflowInputMode
  } else if (field === 'pause') {
    step.pause = value === 'always' || value === 'never' ? value : undefined
  } else {
    step.onFailure = value === 'continue' ? 'continue' : undefined
  }
  syncSelectedNode()
}

function setEnabled(event: Event) {
  const step = selectedStep.value
  if (!step) return
  step.enabled = (event.target as HTMLInputElement).checked ? undefined : false
  syncSelectedNode()
}

function setMaxTurns(event: Event) {
  const step = selectedStep.value
  if (!step) return
  const raw = (event.target as HTMLInputElement).value.trim()
  step.maxTurns = raw ? Number(raw) : undefined
}

function addSkillToStep(skillSlug: string) {
  const step = selectedStep.value
  if (!step || !skillSlug) return
  const list = step.skills ? [...step.skills] : []
  if (!list.includes(skillSlug)) list.push(skillSlug)
  step.skills = list
  skillSearch.value = ''
  syncSelectedNode()
}

function removeSkillFromStep(skillSlug: string) {
  const step = selectedStep.value
  if (!step) return
  step.skills = (step.skills || []).filter(s => s !== skillSlug)
  if (!step.skills.length) step.skills = undefined
  syncSelectedNode()
}

function toggleStepReview(step: WorkflowStep, enabled: boolean) {
  if (enabled) {
    step.review = {
      enabled: true,
      mode: step.review?.mode || reviewDefaultMode.value,
      criteria: step.review?.criteria || [],
      reworkTargetStepId: step.review?.reworkTargetStepId,
      maxReworkCycles: step.review?.maxReworkCycles ?? reviewMaxReworkCycles.value,
    }
  } else {
    step.review = undefined
  }
  syncStepNode(step)
}

function setReviewMode(value: string) {
  const step = selectedStep.value
  if (!step?.review) return
  if (value === 'human' || value === 'agent' || value === 'both') {
    step.review.mode = value
    syncSelectedNode()
  }
}

function setReviewReworkTarget(value: string) {
  const step = selectedStep.value
  if (!step?.review) return
  step.review.reworkTargetStepId = value || undefined
  syncSelectedNode()
}

function setReviewMaxCycles(event: Event) {
  const step = selectedStep.value
  if (!step?.review) return
  const raw = Number((event.target as HTMLInputElement).value)
  step.review.maxReworkCycles = Number.isFinite(raw) ? Math.min(5, Math.max(0, Math.round(raw))) : 2
  syncSelectedNode()
}

const selectedCriteriaText = computed({
  get: () => (selectedStep.value?.review?.criteria || []).join('\n'),
  set: (val: string) => {
    const step = selectedStep.value
    if (!step?.review) return
    step.review.criteria = val.split('\n').map(l => l.trim()).filter(Boolean)
    syncSelectedNode()
  },
})

function toggleMatrixEnabled(step: WorkflowStep) {
  if (isRunning.value) return
  step.enabled = step.enabled === false ? undefined : false
  syncStepNode(step)
}

function cycleMatrixAutomation(step: WorkflowStep) {
  if (isRunning.value) return
  if (step.pause === 'never') step.pause = 'always'
  else if (step.pause === 'always') step.pause = undefined
  else step.pause = 'never'
  syncStepNode(step)
}

function selectKnownProject(path: string) {
  if (!path) return
  projectDir.value = path
  const match = knownProjects.value.find(p => p.path === path)
  if (match && !projectName.value.trim()) {
    projectName.value = match.name
  }
  if (claudeProjectId.value && !projectFolders.value.includes(path)) {
    claudeProjectId.value = ''
    projectFolders.value = []
  }
  void fetchJiraStatus(false)
}

function selectClaudeProject(project: ClaudeDesktopProject, folderPath?: string) {
  claudeProjectId.value = project.id
  projectName.value = project.name
  projectFolders.value = project.folders.map(folder => folder.path)
  if (folderPath) projectDir.value = folderPath
  void fetchJiraStatus(false)
}

onUnmounted(() => {
  canvasObserver?.disconnect()
  canvasObserver = null
  if (fitTimer) clearTimeout(fitTimer)
  if (import.meta.client) window.removeEventListener('resize', fitGraph)
})

async function save() {
  if (!workflow.value) return
  saving.value = true
  try {
    const updated = await update(slug, graphPayload())
    workflow.value = updated
    toast.add({ title: 'Workflow saved', color: 'success' })
    if (updated.slug !== slug) await router.push(`/workflows/${updated.slug}`)
  } catch (e: any) {
    toast.add({ title: 'Failed to save', description: e.data?.message || e.message, color: 'error' })
  } finally {
    saving.value = false
  }
}

async function renameWorkflow(next: string) {
  name.value = next
  const updated = await update(slug, graphPayload())
  name.value = updated.name
  if (workflow.value) workflow.value = updated
  if (updated.slug !== slug) await router.push(`/workflows/${updated.slug}`)
}

async function deleteWorkflow() {
  if (!confirm('Delete this workflow?')) return
  try {
    await remove(slug)
    router.push('/workflows')
  } catch (e: any) {
    toast.add({ title: 'Failed to delete', description: e.data?.message || e.message, color: 'error' })
  }
}

async function startRun(prompt: string, options: WorkflowRunOptions) {
  showRunModal.value = false
  if (!workflow.value) return
  const savedSteps = stepsForSave()
  const ordered = runSteps.value.map(step => savedSteps.find(item => item.id === step.id) || step)
  logSteps.value = ordered
  const w: Workflow = {
    ...workflow.value,
    steps: ordered,
    edges: persistedEdges.value,
    pauseBetweenSteps: pauseBetweenSteps.value,
    defaultInput: defaultInput.value,
    projectConfig: {
      ...(buildProjectConfig() || {}),
      ...(options.projectName ? { projectName: options.projectName } : {}),
      ...(options.claudeProjectId ? { claudeProjectId: options.claudeProjectId } : {}),
      ...(options.projectFolders?.length ? { projectFolders: options.projectFolders } : {}),
      ...(options.projectDir ? { projectDir: options.projectDir } : {}),
    },
    reviewPolicy: buildReviewPolicy(),
  }
  await run(w, prompt, options)
  try {
    await update(slug, { lastRunAt: new Date().toISOString() } as any)
  } catch {
    // Non-critical
  }
}
</script>

<template>
  <div class="flex flex-col h-full">
    <div
      class="h-14 flex items-center gap-3 px-4 shrink-0 sticky top-0 z-10"
      style="border-bottom: 1px solid var(--border-subtle); background: var(--surface-base);"
    >
      <BackButton to="/workflows" label="Back to workflows" />

      <div class="flex-1 min-w-0">
        <input
          v-if="editingName"
          v-model="name"
          class="field-input text-[14px] font-medium w-full max-w-xs"
          @blur="editingName = false"
          @keydown.enter="editingName = false"
        />
        <button
          v-else
          class="text-[14px] font-medium truncate text-left"
          style="color: var(--text-primary);"
          @click="editingName = true"
        >
          {{ name || 'Untitled Workflow' }}
        </button>
      </div>

      <UButton
        label="Add Agent"
        icon="i-lucide-plus"
        size="sm"
        variant="soft"
        :disabled="isRunning"
        @click="openAgentPicker"
      />

      <span
        v-if="isRunning && runningCount > 1"
        class="hidden sm:inline-flex text-[10px] font-mono px-2 py-0.5 rounded-full"
        style="background: rgba(229, 169, 62, 0.12); color: var(--accent);"
      >
        {{ runningCount }} running in parallel
      </span>
      <UButton
        v-if="isRunning"
        label="Stop"
        icon="i-lucide-square"
        size="sm"
        color="error"
        variant="soft"
        @click="stop"
      />
      <UButton
        v-else
        label="Run"
        icon="i-lucide-play"
        size="sm"
        :disabled="!canRun"
        @click="() => { showRunModal = true }"
      />
      <UButton
        :to="`/workflows/history?workflow=${encodeURIComponent(slug)}`"
        label="History"
        icon="i-lucide-history"
        size="sm"
        variant="soft"
      />
      <UButton
        label="Clone"
        icon="i-lucide-copy"
        size="sm"
        variant="soft"
        @click="cloneCurrentWorkflow"
      />
      <RenameButton
        appearance="label"
        :label="name || 'Workflow'"
        kind="workflow"
        detail="The file name becomes a lowercase version of this name. The agents in its steps stay."
        :action="renameWorkflow"
      />
      <UButton label="Save" icon="i-lucide-save" size="sm" variant="soft" :loading="saving" @click="save" />
      <UButton icon="i-lucide-trash-2" size="sm" variant="ghost" color="error" @click="deleteWorkflow" />
    </div>

    <div class="px-4 py-2 flex flex-wrap items-center gap-3" style="border-bottom: 1px solid var(--border-subtle);">
      <input
        v-if="editingDescription"
        v-model="description"
        class="field-input text-[12px] flex-1 min-w-[200px] max-w-xl"
        placeholder="Workflow description..."
        @blur="editingDescription = false"
        @keydown.enter="editingDescription = false"
      />
      <button
        v-else
        class="text-[12px] text-left flex-1 min-w-0 truncate"
        style="color: var(--text-tertiary);"
        @click="editingDescription = true"
      >
        {{ description || 'Click to add a description...' }}
      </button>

      <div class="flex items-center gap-2 shrink-0 text-[11px] font-mono">
        <span
          v-if="projectDir"
          class="px-2 py-0.5 rounded truncate max-w-[220px]"
          style="background: var(--surface-raised); border: 1px solid var(--border-subtle); color: var(--text-secondary);"
          :title="projectDir"
        >
          {{ projectName || projectDir.split('/').pop() }}
        </span>
        <span
          v-if="preflightIssues.length"
          class="px-2 py-0.5 rounded"
          :style="hasBlockingIssues(preflightIssues)
            ? 'background: rgba(248, 113, 113, 0.12); color: var(--error);'
            : 'background: rgba(229, 169, 62, 0.12); color: var(--accent);'"
        >
          {{ preflightIssues.length }} preflight {{ preflightIssues.length === 1 ? 'issue' : 'issues' }}
        </span>
        <span
          v-if="jiraEnabled"
          class="px-2 py-0.5 rounded"
          :style="jiraStatus?.available
            ? 'background: rgba(34, 197, 94, 0.12); color: var(--success, #22c55e);'
            : 'background: rgba(59, 130, 246, 0.12); color: #60a5fa;'"
        >
          Jira: {{ jiraMcpServer || jiraStatus?.preferredMcpServer || 'npi-jira-skill' }}
        </span>
      </div>
    </div>

    <div class="flex-1 flex min-h-0">
      <!-- Canvas + Execution Log + Right Inspector -->
      <div class="flex-1 flex flex-col min-w-0 min-h-0">
        <div class="flex-1 flex min-h-0">
          <div ref="canvasEl" class="workflow-canvas graph-canvas relative w-full md:w-1/2 min-h-[300px] min-w-0">
            <VueFlow
              ref="flowRef"
              v-model:nodes="flowNodes"
              v-model:edges="flowEdges"
              fit-view-on-init
              :min-zoom="0.2"
              :max-zoom="1"
              :nodes-draggable="!isRunning"
              :nodes-connectable="!isRunning"
              :edges-updatable="!isRunning"
              :elements-selectable="!isRunning"
              :pan-on-drag="isRunning"
              :selection-key-code="isRunning ? null : true"
              :selection-mode="SelectionMode.Partial"
              :connection-radius="36"
              snap-to-grid
              :snap-grid="[16, 16]"
              delete-key-code="Backspace"
              @nodes-change="onNodesChange"
              @connect="onConnect"
              @edge-update="onEdgeUpdate"
              @node-click="onNodeClick"
              @pane-click="onPaneClick"
              @node-drag-stop="onNodeDragStop"
              @selection-drag-stop="onNodeDragStop"
              @selection-end="syncInspectorFromSelection"
              @pane-ready="fitGraph"
              @nodes-initialized="fitGraph"
            >
              <template #node-workflow="nodeProps">
                <WorkflowNode
                  :data="nodeProps.data"
                  :selected="nodeProps.selected"
                  @remove="removeStep(nodeProps.id)"
                />
              </template>

              <Controls position="bottom-right" />
              <MiniMap v-if="workflowSteps.length >= 5" position="bottom-left" />
            </VueFlow>

            <div
              v-if="!workflowSteps.length && workflow"
              class="absolute inset-0 flex items-center justify-center"
            >
              <div class="text-center space-y-3 max-w-xs">
                <UIcon name="i-lucide-mouse-pointer-click" class="size-8 mx-auto" style="color: var(--text-disabled);" />
                <p class="text-[13px]" style="color: var(--text-tertiary);">
                  Add an agent to start the graph, then connect each step’s dots.
                </p>
                <UButton
                  label="Add Agent"
                  icon="i-lucide-plus"
                  size="sm"
                  :disabled="isRunning"
                  @click="openAgentPicker"
                />
              </div>
            </div>
          </div>

          <!-- Right Inspector -->
          <aside
            v-if="workflow"
            class="nokey hidden md:flex w-1/2 min-w-0 shrink-0 flex-col gap-3 p-3 overflow-y-auto"
            style="background: var(--surface-raised); border-left: 1px solid var(--border-subtle);"
          >
            <!-- MULTI SELECT -->
            <template v-if="selectedIds.length > 1">
              <div class="flex items-center gap-2">
                <BackButton label="Back to workflow settings" @click="onPaneClick" />
                <div class="text-[11px] font-semibold" style="color: var(--text-primary);">
                  {{ selectedIds.length }} steps selected
                </div>
              </div>
              <p class="text-[12px] leading-relaxed" style="color: var(--text-secondary);">
                Drag the selection box to move these steps together. Hold Space and drag the canvas to pan.
              </p>
              <UButton
                label="Remove selected"
                icon="i-lucide-trash-2"
                size="xs"
                color="error"
                variant="soft"
                :disabled="isRunning"
                @click="removeSelectedSteps"
              />
            </template>

            <!-- STEP INSPECTOR -->
            <template v-else-if="selectedStep">
              <div class="flex items-center gap-2">
                <BackButton label="Back to workflow settings" @click="onPaneClick" />
                <div class="text-[11px] font-semibold" style="color: var(--text-primary);">
                  Step {{ runSteps.findIndex(step => step.id === selectedStep!.id) + 1 }}
                </div>
              </div>

              <label class="flex items-center gap-2 text-[12px]" style="color: var(--text-secondary);">
                <input type="checkbox" :checked="selectedStep.enabled !== false" :disabled="isRunning" @change="setEnabled" />
                Include in the run
              </label>

              <div class="grid grid-cols-3 gap-2">
                <label class="col-span-2 block space-y-1">
                  <span class="text-[10px]" style="color: var(--text-disabled);">Label</span>
                  <input v-model="selectedStep.label" class="field-input w-full text-[12px]" :disabled="isRunning" @input="syncSelectedNode" />
                </label>
                <label class="block space-y-1">
                  <span class="text-[10px]" style="color: var(--text-disabled);">Phase</span>
                  <input v-model="selectedStep.phase" placeholder="build" class="field-input w-full text-[12px]" :disabled="isRunning" @input="syncSelectedNode" />
                </label>
              </div>

              <label class="block space-y-1">
                <span class="text-[10px]" style="color: var(--text-disabled);">Automation mode</span>
                <select class="field-input w-full text-[12px]" :value="selectedStep.pause || ''" :disabled="isRunning" @change="setStepField('pause', ($event.target as HTMLSelectElement).value)">
                  <option value="">Follow workflow default</option>
                  <option value="never">Automated (continue without pausing)</option>
                  <option value="always">Manual gate (pause for approval)</option>
                </select>
              </label>

              <!-- Attached Existing Skills -->
              <div class="space-y-1.5 rounded-lg p-2.5" style="background: var(--surface-base); border: 1px solid var(--border-subtle);">
                <div class="flex items-center justify-between">
                  <span class="text-[10px] font-medium" style="color: var(--text-secondary);">Attached Skills</span>
                  <span class="text-[9px] font-mono text-meta">{{ selectedStep.skills?.length || 0 }}</span>
                </div>
                <div v-if="selectedStep.skills?.length" class="flex flex-wrap gap-1">
                  <span
                    v-for="sk in selectedStep.skills"
                    :key="sk"
                    class="inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded"
                    style="background: var(--surface-raised); border: 1px solid var(--border-subtle); color: var(--text-primary);"
                  >
                    {{ sk }}
                    <button
                      type="button"
                      class="hover:opacity-100 opacity-60"
                      :disabled="isRunning"
                      @click="removeSkillFromStep(sk)"
                    >
                      <UIcon name="i-lucide-x" class="size-2.5" />
                    </button>
                  </span>
                </div>
                <input
                  v-model="skillSearch"
                  placeholder="Search existing skills to attach..."
                  class="field-input w-full text-[11px]"
                  :disabled="isRunning"
                />
                <div v-if="skillSearch.trim() || !selectedStep.skills?.length" class="max-h-28 overflow-y-auto space-y-0.5">
                  <button
                    v-for="sk in availableSkillsToAdd"
                    :key="sk.slug"
                    type="button"
                    class="w-full text-left px-2 py-1 rounded text-[11px] hover-bg flex items-center justify-between gap-2"
                    style="color: var(--text-secondary);"
                    :disabled="isRunning"
                    @click="addSkillToStep(sk.slug)"
                  >
                    <span class="truncate font-mono">{{ sk.slug }}</span>
                    <UIcon name="i-lucide-plus" class="size-3 shrink-0 text-meta" />
                  </button>
                  <div v-if="!availableSkillsToAdd.length" class="text-[10px] text-meta px-2 py-1">
                    No matching skills
                  </div>
                </div>
              </div>

              <!-- Review Gate Configuration -->
              <div class="space-y-2 rounded-lg p-2.5" style="background: var(--surface-base); border: 1px solid var(--border-subtle);">
                <label class="flex items-center gap-2 text-[11px] font-medium" style="color: var(--text-primary);">
                  <input
                    type="checkbox"
                    :checked="Boolean(selectedStep.review?.enabled)"
                    :disabled="isRunning"
                    @change="toggleStepReview(selectedStep!, ($event.target as HTMLInputElement).checked)"
                  />
                  <UIcon name="i-lucide-shield-check" class="size-3.5" style="color: var(--accent);" />
                  Formal Review Gate
                </label>

                <template v-if="selectedStep.review?.enabled">
                  <label class="block space-y-1">
                    <span class="text-[10px]" style="color: var(--text-disabled);">Review mode</span>
                    <select class="field-input w-full text-[11px]" :value="selectedStep.review.mode" :disabled="isRunning" @change="setReviewMode(($event.target as HTMLSelectElement).value)">
                      <option v-for="rm in REVIEW_MODES" :key="rm.value" :value="rm.value">{{ rm.label }}</option>
                    </select>
                  </label>

                  <label class="block space-y-1">
                    <span class="text-[10px]" style="color: var(--text-disabled);">On changes requested, send back to</span>
                    <select class="field-input w-full text-[11px]" :value="selectedStep.review.reworkTargetStepId || ''" :disabled="isRunning" @change="setReviewReworkTarget(($event.target as HTMLSelectElement).value)">
                      <option value="">Re-run this step</option>
                      <option v-for="candidate in runSteps" :key="candidate.id" :value="candidate.id">
                        {{ candidate.label }}
                      </option>
                    </select>
                  </label>

                  <label class="block space-y-1">
                    <span class="text-[10px]" style="color: var(--text-disabled);">Max auto-rework cycles</span>
                    <input
                      type="number"
                      min="0"
                      max="5"
                      :value="selectedStep.review.maxReworkCycles ?? 2"
                      class="field-input w-full text-[11px]"
                      :disabled="isRunning"
                      @change="setReviewMaxCycles"
                    />
                  </label>

                  <label class="block space-y-1">
                    <span class="text-[10px]" style="color: var(--text-disabled);">Checklist criteria (one per line)</span>
                    <textarea
                      v-model="selectedCriteriaText"
                      rows="3"
                      class="field-input w-full text-[11px] resize-y"
                      placeholder="Tests pass&#10;Matches Jira acceptance criteria"
                      :disabled="isRunning"
                    />
                  </label>
                </template>
              </div>

              <label class="block space-y-1">
                <span class="text-[10px]" style="color: var(--text-disabled);">Instructions</span>
                <textarea
                  v-model="selectedStep.prompt"
                  rows="4"
                  class="field-input w-full text-[12px] resize-y"
                  placeholder="Sent to this agent ahead of its input."
                  :disabled="isRunning"
                  @input="syncSelectedNode"
                />
              </label>

              <div class="grid grid-cols-2 gap-2">
                <label class="block space-y-1">
                  <span class="text-[10px]" style="color: var(--text-disabled);">Receives</span>
                  <select class="field-input w-full text-[11px]" :value="selectedStep.input || ''" :disabled="isRunning" @change="setStepField('input', ($event.target as HTMLSelectElement).value)">
                    <option value="">Default</option>
                    <option v-for="mode in INPUT_MODES" :key="mode.value" :value="mode.value">{{ mode.label }}</option>
                  </select>
                </label>
                <label class="block space-y-1">
                  <span class="text-[10px]" style="color: var(--text-disabled);">On failure</span>
                  <select class="field-input w-full text-[11px]" :value="selectedStep.onFailure || 'stop'" :disabled="isRunning" @change="setStepField('onFailure', ($event.target as HTMLSelectElement).value)">
                    <option value="stop">Stop</option>
                    <option value="continue">Continue</option>
                  </select>
                </label>
              </div>

              <div class="grid grid-cols-2 gap-2">
                <label class="block space-y-1">
                  <span class="text-[10px]" style="color: var(--text-disabled);">Model</span>
                  <select class="field-input w-full text-[11px]" :value="selectedStep.model || ''" :disabled="isRunning" @change="setStepField('model', ($event.target as HTMLSelectElement).value)">
                    <option value="">Agent default</option>
                    <option v-for="option in MODEL_OPTIONS_COMPACT" :key="option.value" :value="option.value">{{ option.label }}</option>
                  </select>
                </label>
                <label class="block space-y-1">
                  <span class="text-[10px]" style="color: var(--text-disabled);">Tool turns</span>
                  <input
                    :value="selectedStep.maxTurns ?? ''"
                    type="number"
                    min="1"
                    max="50"
                    placeholder="10"
                    class="field-input w-full text-[11px]"
                    :disabled="isRunning"
                    @change="setMaxTurns"
                  />
                </label>
              </div>

              <div class="flex gap-2 pt-1">
                <UButton label="Duplicate" icon="i-lucide-copy" size="xs" variant="soft" color="neutral" :disabled="isRunning" @click="duplicateStep(selectedStep.id)" />
                <UButton label="Remove" icon="i-lucide-trash-2" size="xs" color="error" variant="soft" :disabled="isRunning" @click="removeStep(selectedStep.id)" />
              </div>
            </template>

            <!-- WORKFLOW INSPECTOR (PROJECT/JIRA + AUTOMATION/REVIEW) -->
            <template v-else>
              <div class="flex items-center gap-1 p-0.5 rounded-lg" style="background: var(--surface-base); border: 1px solid var(--border-subtle);">
                <button
                  type="button"
                  class="flex-1 text-[11px] font-medium py-1.5 rounded-md transition-colors"
                  :style="workflowTab === 'project' ? 'background: var(--surface-raised); color: var(--text-primary);' : 'color: var(--text-tertiary);'"
                  @click="workflowTab = 'project'"
                >
                  Project & Jira
                </button>
                <button
                  type="button"
                  class="flex-1 text-[11px] font-medium py-1.5 rounded-md transition-colors"
                  :style="workflowTab === 'automation' ? 'background: var(--surface-raised); color: var(--text-primary);' : 'color: var(--text-tertiary);'"
                  @click="workflowTab = 'automation'"
                >
                  Automation & Review
                </button>
              </div>

              <!-- TAB 1: PROJECT & JIRA -->
              <template v-if="workflowTab === 'project'">
                <ClaudeProjectPicker
                  :disabled="isRunning"
                  :selected-project-id="claudeProjectId"
                  :selected-dir="projectDir"
                  @select="selectClaudeProject"
                />

                <label class="block space-y-1">
                  <span class="text-[10px]" style="color: var(--text-disabled);">Project name</span>
                  <input v-model="projectName" placeholder="e.g., Accion Agent Manager" class="field-input w-full text-[12px]" :disabled="isRunning" />
                </label>

                <div class="space-y-1">
                  <span class="text-[10px]" style="color: var(--text-disabled);">Working folder</span>
                  <div class="flex gap-1.5">
                    <input v-model="projectDir" placeholder="/Users/you/project" class="field-input flex-1 min-w-0 text-[11px] font-mono" :disabled="isRunning" />
                    <FolderPickButton compact prompt="Select target project folder" :disabled="isRunning" @pick="projectDir = $event; fetchJiraStatus(false)" />
                  </div>
                  <select
                    v-if="knownProjects.length"
                    class="field-input w-full text-[11px]"
                    :value="''"
                    :disabled="isRunning"
                    @change="selectKnownProject(($event.target as HTMLSelectElement).value)"
                  >
                    <option value="">Or pick a recent folder...</option>
                    <option v-for="proj in knownProjects" :key="proj.path" :value="proj.path">
                      {{ proj.name }}
                    </option>
                  </select>
                  <p v-if="claudeProjectId" class="text-[10px] leading-relaxed" style="color: var(--text-tertiary);">
                    Tests, git, and writes start here. The selected Claude project still opens its other folders.
                  </p>
                </div>

                <label class="block space-y-1">
                  <span class="text-[10px]" style="color: var(--text-disabled);">Base git branch</span>
                  <input v-model="baseBranch" placeholder="main" class="field-input w-full text-[12px] font-mono" :disabled="isRunning" />
                </label>

                <div class="grid grid-cols-2 gap-2">
                  <label class="block space-y-1">
                    <span class="text-[10px]" style="color: var(--text-disabled);">Test command</span>
                    <input v-model="testCommand" placeholder="bun test" class="field-input w-full text-[11px] font-mono" :disabled="isRunning" />
                  </label>
                  <label class="block space-y-1">
                    <span class="text-[10px]" style="color: var(--text-disabled);">Lint / Typecheck</span>
                    <input v-model="lintCommand" placeholder="bun run typecheck" class="field-input w-full text-[11px] font-mono" :disabled="isRunning" />
                  </label>
                </div>

                <!-- Jira MCP Config -->
                <div class="space-y-2 rounded-lg p-2.5" style="background: var(--surface-base); border: 1px solid var(--border-subtle);">
                  <div class="flex items-center justify-between gap-2">
                    <label class="flex items-center gap-2 text-[11px] font-medium" style="color: var(--text-primary);">
                      <input v-model="jiraEnabled" type="checkbox" :disabled="isRunning" />
                      Jira MCP Integration
                    </label>
                    <button
                      type="button"
                      class="text-[10px] text-meta hover:underline flex items-center gap-1"
                      :disabled="checkingJira"
                      @click="fetchJiraStatus(true)"
                    >
                      <UIcon name="i-lucide-refresh-cw" class="size-2.5" :class="{ 'animate-spin': checkingJira }" />
                      Detect
                    </button>
                  </div>

                  <div v-if="jiraStatus" class="text-[10px] leading-snug space-y-1">
                    <div
                      v-if="jiraStatus.available"
                      class="flex items-center gap-1.5"
                      style="color: var(--success, #22c55e);"
                    >
                      <UIcon name="i-lucide-check-circle-2" class="size-3 shrink-0" />
                      <span class="truncate">Detected: {{ jiraStatus.preferredMcpServer }}</span>
                    </div>
                    <div v-else class="flex items-center gap-1.5" style="color: var(--text-tertiary);">
                      <UIcon name="i-lucide-info" class="size-3 shrink-0" />
                      <span>No connected Jira MCP detected yet</span>
                    </div>
                    <div v-if="jiraStatus.hasNpiJiraSkill" class="text-meta">
                      Fallback skill ready: <code class="font-mono">npi-jira-skill</code>
                    </div>
                  </div>

                  <template v-if="jiraEnabled">
                    <label class="block space-y-1">
                      <span class="text-[10px]" style="color: var(--text-disabled);">Jira MCP server</span>
                      <select
                        v-if="jiraStatus?.servers.length"
                        v-model="jiraMcpServer"
                        class="field-input w-full text-[11px]"
                        :disabled="isRunning"
                      >
                        <option value="">Auto-detect connected MCP</option>
                        <option v-for="srv in jiraStatus.servers" :key="srv.name" :value="srv.name">
                          {{ srv.name }} ({{ srv.status }})
                        </option>
                      </select>
                      <input
                        v-else
                        v-model="jiraMcpServer"
                        placeholder="claude.ai Atlassian MCP"
                        class="field-input w-full text-[11px]"
                        :disabled="isRunning"
                      />
                    </label>

                    <div class="grid grid-cols-2 gap-2">
                      <label class="block space-y-1">
                        <span class="text-[10px]" style="color: var(--text-disabled);">Project key</span>
                        <input v-model="jiraProjectKey" placeholder="VE" class="field-input w-full text-[11px] font-mono" :disabled="isRunning" />
                      </label>
                      <label class="block space-y-1">
                        <span class="text-[10px]" style="color: var(--text-disabled);">Default ticket</span>
                        <input v-model="jiraDefaultIssueKey" placeholder="VE-2354" class="field-input w-full text-[11px] font-mono" :disabled="isRunning" />
                      </label>
                    </div>

                    <label class="flex items-center gap-2 text-[11px]" style="color: var(--text-secondary);">
                      <input v-model="jiraConfirmWrites" type="checkbox" :disabled="isRunning" />
                      Require confirmation before Jira writes
                    </label>
                  </template>
                </div>
              </template>

              <!-- TAB 2: AUTOMATION & REVIEW -->
              <template v-else>
                <label class="flex items-center gap-2 text-[12px]" style="color: var(--text-secondary);">
                  <input v-model="pauseBetweenSteps" type="checkbox" :disabled="isRunning" />
                  Pause after each step by default
                </label>
                <p class="text-[11px] leading-relaxed" style="color: var(--text-tertiary);">
                  Independent branches run together. A join step waits until every incoming branch has finished.
                </p>

                <label class="block space-y-1">
                  <span class="text-[10px]" style="color: var(--text-disabled);">Default step input</span>
                  <select v-model="defaultInput" class="field-input w-full text-[12px]" :disabled="isRunning">
                    <option v-for="mode in INPUT_MODES" :key="mode.value" :value="mode.value">{{ mode.label }}</option>
                  </select>
                </label>

                <div class="space-y-2 rounded-lg p-2.5" style="background: var(--surface-base); border: 1px solid var(--border-subtle);">
                  <div class="text-[11px] font-medium" style="color: var(--text-primary);">Review System Policy</div>
                  <label class="block space-y-1">
                    <span class="text-[10px]" style="color: var(--text-disabled);">Default review gate mode</span>
                    <select v-model="reviewDefaultMode" class="field-input w-full text-[11px]" :disabled="isRunning">
                      <option v-for="rm in REVIEW_MODES" :key="rm.value" :value="rm.value">{{ rm.label }}</option>
                    </select>
                  </label>
                  <label class="block space-y-1">
                    <span class="text-[10px]" style="color: var(--text-disabled);">Default max auto-rework cycles</span>
                    <input v-model.number="reviewMaxReworkCycles" type="number" min="0" max="5" class="field-input w-full text-[11px]" :disabled="isRunning" />
                  </label>
                  <label class="flex items-center gap-2 text-[11px]" style="color: var(--text-secondary);">
                    <input v-model="reviewStrictGates" type="checkbox" :disabled="isRunning" />
                    Enforce review gates before release
                  </label>
                </div>

                <!-- Step Automation Matrix -->
                <div class="space-y-1.5">
                  <div class="flex items-center justify-between">
                    <span class="text-[11px] font-medium" style="color: var(--text-secondary);">Step Automation & Gates</span>
                    <span class="text-[9px] text-meta">Click pills to toggle</span>
                  </div>
                  <div class="space-y-1">
                    <div
                      v-for="(step, idx) in runSteps"
                      :key="step.id"
                      class="rounded-lg px-2 py-1.5 flex items-center gap-1.5 text-[11px]"
                      style="background: var(--surface-base); border: 1px solid var(--border-subtle);"
                      :class="{ 'opacity-50': step.enabled === false }"
                    >
                      <button
                        type="button"
                        class="flex-1 min-w-0 text-left truncate hover:underline"
                        style="color: var(--text-primary);"
                        @click="selectedId = step.id"
                      >
                        <span class="font-mono text-[9px] text-meta mr-1">#{{ idx + 1 }}</span>{{ step.label }}
                      </button>

                      <button
                        type="button"
                        class="text-[9px] font-mono px-1.5 py-0.5 rounded shrink-0"
                        :style="step.enabled === false
                          ? 'background: var(--surface-raised); color: var(--text-disabled);'
                          : 'background: rgba(34, 197, 94, 0.12); color: var(--success, #22c55e);'"
                        title="Toggle step on/off"
                        @click="toggleMatrixEnabled(step)"
                      >
                        {{ step.enabled === false ? 'Off' : 'On' }}
                      </button>

                      <button
                        type="button"
                        class="text-[9px] font-mono px-1.5 py-0.5 rounded shrink-0"
                        :style="step.pause === 'never'
                          ? 'background: rgba(34, 197, 94, 0.12); color: var(--success, #22c55e);'
                          : step.pause === 'always'
                            ? 'background: rgba(229, 169, 62, 0.15); color: var(--accent);'
                            : 'background: var(--surface-raised); color: var(--text-tertiary);'"
                        title="Cycle: Auto / Pause / Default"
                        @click="cycleMatrixAutomation(step)"
                      >
                        {{ step.pause === 'never' ? 'Auto' : step.pause === 'always' ? 'Pause' : 'Def' }}
                      </button>

                      <button
                        type="button"
                        class="text-[9px] font-mono px-1.5 py-0.5 rounded shrink-0"
                        :style="step.review?.enabled
                          ? 'background: rgba(229, 169, 62, 0.16); color: var(--accent);'
                          : 'background: var(--surface-raised); color: var(--text-disabled);'"
                        title="Toggle Review Gate"
                        @click="toggleStepReview(step, !step.review?.enabled)"
                      >
                        Gate
                      </button>
                    </div>
                  </div>
                </div>
              </template>
            </template>
          </aside>
        </div>

        <div
          v-if="allCompleted && execSteps.length > 0"
          class="px-4 py-2.5 flex items-center gap-2"
          style="background: rgba(74, 222, 128, 0.06); border-top: 1px solid rgba(74, 222, 128, 0.12);"
        >
          <UIcon name="i-lucide-check-circle" class="size-4" style="color: var(--success, #22c55e);" />
          <span class="text-[12px] font-medium" style="color: var(--success, #22c55e);">Workflow complete</span>
          <UButton
            v-if="currentRunId"
            :to="`/workflows/history/${slug}/${currentRunId}`"
            label="View this run"
            icon="i-lucide-history"
            size="xs"
            variant="soft"
            class="ml-auto"
          />
        </div>

        <div v-if="execSteps.length > 0" class="p-4">
          <div v-if="currentRunId" class="mb-2 flex justify-end">
            <NuxtLink
              :to="`/workflows/history/${slug}/${currentRunId}`"
              class="text-[11px] hover:underline"
              style="color: var(--accent);"
            >
              Open saved run details
            </NuxtLink>
          </div>
          <WorkflowExecutionLog
            :steps="execSteps"
            :workflow-steps="logSteps.length ? logSteps : runSteps"
            :current-step-index="currentStepIndex"
            :is-paused="isPaused"
            :paused-reason="pausedReason"
            :is-complete="isComplete"
            :can-retry="canRetryFailed"
            :running-count="runningCount"
            :next-step-labels="nextReadyLabels"
            @continue="continueWorkflow"
            @continue-with="continueWith"
            @respond="respondToStep"
            @approve-review="approveReview"
            @request-changes="requestChanges"
            @retry="retryCurrentStep"
            @skip="skipCurrentStep"
            @stop="stop"
          />
        </div>
      </div>
    </div>

    <WorkflowRunModal
      :open="showRunModal"
      :workflow="liveWorkflowPreview"
      :issues="preflightIssues"
      :initial-prompt="rerunPrompt"
      :initial-project-dir="rerunProjectDir"
      :initial-jira-issue-key="rerunJiraIssueKey"
      :initial-automation="rerunAutomation"
      @update:open="showRunModal = $event"
      @start="startRun"
    />

    <UModal v-model:open="showAgentPicker">
      <template #content>
        <div class="p-4 space-y-3 bg-overlay">
          <h3 class="text-page-title">Add Agent</h3>
          <p class="text-[12px]" style="color: var(--text-tertiary);">
            Search and pick an agent to add it as a workflow step.
          </p>
          <input
            v-model="paletteSearch"
            placeholder="Search agents..."
            class="field-search w-full"
          />
          <div class="space-y-1 max-h-[min(60vh,420px)] overflow-y-auto">
            <button
              v-for="agent in filteredAgents"
              :key="agent.slug"
              class="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover-bg text-left"
              @click="addStep(agent.slug)"
            >
              <div
                class="size-2 rounded-full shrink-0"
                :style="{ background: getAgentColor(agent.frontmatter.color) }"
              />
              <span class="min-w-0 flex-1">
                <span class="block text-[12px] truncate" style="color: var(--text-primary);">
                  {{ agent.frontmatter.name }}
                </span>
                <span v-if="agent.frontmatter.description" class="block text-[10px] truncate" style="color: var(--text-disabled);">
                  {{ agent.frontmatter.description }}
                </span>
              </span>
            </button>
            <div v-if="!filteredAgents.length" class="text-[11px] text-center py-6 text-meta">
              No agents found
            </div>
          </div>
          <div class="flex justify-end">
            <UButton label="Cancel" variant="ghost" color="neutral" size="sm" @click="() => { showAgentPicker = false }" />
          </div>
        </div>
      </template>
    </UModal>
  </div>
</template>

<style scoped>
.workflow-canvas {
  height: 100%;
}

.workflow-canvas :deep(.vue-flow) {
  width: 100%;
  height: 100%;
  background: transparent;
}

.workflow-canvas :deep(.vue-flow__background) {
  background: transparent !important;
}

.workflow-canvas :deep(.vue-flow__minimap) {
  margin: 12px;
}

.workflow-canvas :deep(.vue-flow__selection),
.workflow-canvas :deep(.vue-flow__nodesselection-rect) {
  background: color-mix(in srgb, var(--accent) 10%, transparent);
  border: 1px solid var(--accent);
  border-radius: 10px;
}
</style>
