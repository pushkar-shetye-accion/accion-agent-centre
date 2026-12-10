<script setup lang="ts">
import { MarkerType, VueFlow } from '@vue-flow/core'
import { Controls } from '@vue-flow/controls'
import { MiniMap } from '@vue-flow/minimap'
import '@vue-flow/core/dist/style.css'
import '@vue-flow/controls/dist/style.css'
import '@vue-flow/minimap/dist/style.css'
import type { Connection, EdgeUpdateEvent, NodeChange, NodeDragEvent, NodeMouseEvent } from '@vue-flow/core'
import type { AgentModel, Workflow, WorkflowEdge, WorkflowInputMode, WorkflowStep } from '~/types'
import { getAgentColor } from '~/utils/colors'
import { MODEL_IDS, MODEL_OPTIONS_COMPACT } from '~/utils/models'
import { orderByEdges, sequentialLinks } from '~/utils/workflowGraph'

definePageMeta({
  key: route => route.fullPath,
})

const INPUT_MODES: { value: WorkflowInputMode; label: string }[] = [
  { value: 'incoming', label: 'Incoming results' },
  { value: 'prompt', label: 'Original prompt' },
  { value: 'both', label: 'Prompt and results' },
  { value: 'instructions', label: 'Instructions only' },
]

interface StepNodeData {
  label: string
  agentSlug: string
  agentColor?: string
  agentModel?: string
  stepNumber: number
  prompt?: string
  enabled?: boolean
  pause?: 'always' | 'never'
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
const { fetchOne, update, remove } = useWorkflows()
const { agents } = useAgents()
const { steps: execSteps, isRunning, isPaused, isComplete, currentStepIndex, run, continueWorkflow, continueWith, respondToStep, stop } = useWorkflowExecution()

const workflow = ref<Workflow | null>(null)
const workflowSteps = ref<WorkflowStep[]>([])
const flowNodes = ref<StepNode[]>([])
const flowEdges = ref<FlowEdge[]>([])
const name = ref('')
const description = ref('')
const saving = ref(false)
const showRunModal = ref(false)
const showMobileAgentPicker = ref(false)
const paletteSearch = ref('')
const editingName = ref(false)
const editingDescription = ref(false)
const pauseBetweenSteps = ref(true)
const defaultInput = ref<WorkflowInputMode>('incoming')
const selectedId = ref<string | null>(null)
const logSteps = ref<WorkflowStep[]>([])
const canvasEl = ref<HTMLElement | null>(null)
const flowRef = ref<{
  screenToFlowCoordinate?: (pos: { x: number; y: number }) => { x: number; y: number }
  fitView?: (opts?: { padding?: number }) => void
} | null>(null)

const ghost = ref<{ name: string; x: number; y: number } | null>(null)
let paletteDrag: { slug: string; name: string; pointerId: number } | null = null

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
      prompt: step.prompt,
      enabled: step.enabled,
      pause: step.pause,
      agentModel: step.model || agentMeta(step.agentSlug).agentModel,
    },
  }
}

function loadGraph(data: Workflow) {
  workflowSteps.value = data.steps.map(step => ({ ...step }))
  flowNodes.value = workflowSteps.value.map((step, index) => makeNode(step, index))
  const links = data.edges !== undefined
    ? data.edges
    : sequentialLinks(workflowSteps.value).map((link, index) => ({
        id: `e-${link.source}-${link.target}-${index}`,
        ...link,
      }))
  flowEdges.value = links.map(decorateEdge)
}

onMounted(async () => {
  try {
    const data = await fetchOne(slug)
    workflow.value = data
    name.value = data.name
    description.value = data.description
    pauseBetweenSteps.value = data.pauseBetweenSteps !== false
    defaultInput.value = data.defaultInput || 'incoming'
    loadGraph(data)
    await nextTick()
    flowRef.value?.fitView?.({ padding: 0.2 })
  } catch {
    toast.add({ title: 'Workflow not found', color: 'error' })
    router.push('/workflows')
  }
})

const persistedEdges = computed<WorkflowEdge[]>(() =>
  flowEdges.value.map(edge => ({ id: edge.id, source: edge.source, target: edge.target })),
)

const runSteps = computed(() => orderByEdges(workflowSteps.value, persistedEdges.value))

const selectedStep = computed(() => workflowSteps.value.find(step => step.id === selectedId.value) || null)

const canRun = computed(() => workflowSteps.value.length > 0 && !isRunning.value)

const filteredAgents = computed(() => {
  if (!paletteSearch.value) return agents.value
  const q = paletteSearch.value.toLowerCase()
  return agents.value.filter(agent => agent.frontmatter.name.toLowerCase().includes(q))
})

const allCompleted = computed(() =>
  execSteps.value.length > 0 && execSteps.value.every(step => step.status === 'completed' || step.status === 'failed' || step.status === 'skipped') && !isRunning.value,
)

function refreshNodeMeta() {
  const numbers = new Map(runSteps.value.map((step, index) => [step.id, index + 1]))
  for (const node of flowNodes.value) {
    const step = workflowSteps.value.find(item => item.id === node.id)
    const exec = execSteps.value.find(item => item.stepId === node.id)
    const meta = agentMeta(node.data.agentSlug)
    node.data.stepNumber = numbers.get(node.id) ?? node.data.stepNumber
    node.data.status = exec?.status
    node.data.label = step?.label || node.data.label
    node.data.prompt = step?.prompt
    node.data.enabled = step?.enabled
    node.data.pause = step?.pause
    node.data.agentColor = meta.agentColor
    node.data.agentModel = step?.model || meta.agentModel
  }
}

watch(execSteps, refreshNodeMeta, { deep: true })
watch(agents, refreshNodeMeta)
watch(
  () => `${workflowSteps.value.map(step => step.id).join('|')}::${persistedEdges.value.map(edge => `${edge.source}>${edge.target}`).join('|')}`,
  refreshNodeMeta,
)

function readMaxTurns(value: number | undefined) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  const turns = Math.min(20, Math.max(1, Math.round(value)))
  return turns === 10 ? undefined : turns
}

function stepsForSave(): WorkflowStep[] {
  return workflowSteps.value.map((step) => {
    const node = flowNodes.value.find(item => item.id === step.id)
    const prompt = step.prompt?.trim()
    const position = node
      ? { x: Math.round(node.position.x), y: Math.round(node.position.y) }
      : step.position
    const maxTurns = readMaxTurns(step.maxTurns)
    return {
      id: step.id,
      agentSlug: step.agentSlug,
      label: step.label.trim() || step.label,
      ...(position ? { position } : {}),
      ...(prompt ? { prompt } : {}),
      ...(step.input ? { input: step.input } : {}),
      ...(step.pause ? { pause: step.pause } : {}),
      ...(step.onFailure === 'continue' ? { onFailure: 'continue' as const } : {}),
      ...(step.enabled === false ? { enabled: false } : {}),
      ...(step.model ? { model: step.model } : {}),
      ...(maxTurns ? { maxTurns } : {}),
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
    position: position ?? { x: 48 + (index % 4) * 220, y: 48 + Math.floor(index / 4) * 140 },
  }
  workflowSteps.value.push(step)
  flowNodes.value.push(makeNode(step, index))
  selectedId.value = step.id
  showMobileAgentPicker.value = false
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

function onNodesChange(changes: NodeChange[]) {
  for (const change of changes) {
    if (change.type !== 'remove') continue
    workflowSteps.value = workflowSteps.value.filter(step => step.id !== change.id)
    if (selectedId.value === change.id) selectedId.value = null
  }
}

function onNodeDragStop({ node }: NodeDragEvent) {
  const step = workflowSteps.value.find(item => item.id === node.id)
  if (!step) return
  step.position = { x: node.position.x, y: node.position.y }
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
}

function syncSelectedNode() {
  const step = selectedStep.value
  if (!step) return
  const node = flowNodes.value.find(item => item.id === step.id)
  if (!node) return
  node.data.label = step.label
  node.data.prompt = step.prompt
  node.data.enabled = step.enabled
  node.data.pause = step.pause
  node.data.agentModel = step.model || agentMeta(step.agentSlug).agentModel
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

function onPalettePointerDown(event: PointerEvent, agentSlug: string, agentName: string) {
  if (event.button !== 0 || isRunning.value) return
  paletteDrag = { slug: agentSlug, name: agentName, pointerId: event.pointerId }
  ghost.value = { name: agentName, x: event.clientX, y: event.clientY }
  window.addEventListener('pointermove', onPalettePointerMove)
  window.addEventListener('pointerup', onPalettePointerUp)
  window.addEventListener('pointercancel', onPalettePointerUp)
}

function onPalettePointerMove(event: PointerEvent) {
  if (!paletteDrag || event.pointerId !== paletteDrag.pointerId || !ghost.value) return
  ghost.value = { name: paletteDrag.name, x: event.clientX, y: event.clientY }
}

function stopPaletteDrag() {
  paletteDrag = null
  ghost.value = null
  window.removeEventListener('pointermove', onPalettePointerMove)
  window.removeEventListener('pointerup', onPalettePointerUp)
  window.removeEventListener('pointercancel', onPalettePointerUp)
}

function onPalettePointerUp(event: PointerEvent) {
  if (!paletteDrag || event.pointerId !== paletteDrag.pointerId) return
  const agentSlug = paletteDrag.slug
  stopPaletteDrag()
  const canvas = canvasEl.value
  if (!canvas) return
  const rect = canvas.getBoundingClientRect()
  const inside = event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom
  if (!inside) return
  const projected = flowRef.value?.screenToFlowCoordinate?.({ x: event.clientX, y: event.clientY })
  addStep(agentSlug, projected ? { x: projected.x - 90, y: projected.y - 45 } : undefined)
}

onUnmounted(stopPaletteDrag)

async function save() {
  if (!workflow.value) return
  saving.value = true
  try {
    const updated = await update(slug, graphPayload())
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

async function startRun(prompt: string, projectDir?: string) {
  showRunModal.value = false
  if (!workflow.value) return
  const ordered = runSteps.value.map(step => {
    const saved = stepsForSave().find(item => item.id === step.id)
    return saved || step
  })
  logSteps.value = ordered
  const w: Workflow = {
    ...workflow.value,
    steps: ordered,
    edges: persistedEdges.value,
    pauseBetweenSteps: pauseBetweenSteps.value,
    defaultInput: defaultInput.value,
  }
  await run(w, prompt, projectDir)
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
      <NuxtLink to="/workflows" class="p-1.5 rounded-lg hover-bg focus-ring">
        <UIcon name="i-lucide-arrow-left" class="size-4 text-meta" />
      </NuxtLink>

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
        class="md:hidden"
        label="Add Agent"
        icon="i-lucide-plus"
        size="xs"
        variant="soft"
        :disabled="isRunning"
        @click="() => { showMobileAgentPicker = true }"
      />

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

    <div class="px-4 py-2" style="border-bottom: 1px solid var(--border-subtle);">
      <input
        v-if="editingDescription"
        v-model="description"
        class="field-input text-[12px] w-full max-w-lg"
        placeholder="Workflow description..."
        @blur="editingDescription = false"
        @keydown.enter="editingDescription = false"
      />
      <button
        v-else
        class="text-[12px] text-left"
        style="color: var(--text-tertiary);"
        @click="editingDescription = true"
      >
        {{ description || 'Click to add a description...' }}
      </button>
    </div>

    <div class="flex-1 flex min-h-0">
      <div
        class="hidden md:flex flex-col w-[220px] shrink-0 overflow-hidden"
        style="border-right: 1px solid var(--border-subtle); background: var(--surface-raised);"
      >
        <div class="px-3 pt-3 pb-2">
          <div class="text-[11px] font-medium mb-2" style="color: var(--text-secondary);">Your Agents</div>
          <input
            v-model="paletteSearch"
            placeholder="Filter..."
            class="field-search w-full text-[11px]"
          />
        </div>
        <div class="flex-1 overflow-y-auto px-2 pb-2 space-y-0.5">
          <div
            v-for="agent in filteredAgents"
            :key="agent.slug"
            class="palette-agent flex items-center gap-2 px-2.5 py-2 rounded-lg cursor-grab active:cursor-grabbing hover-bg transition-colors"
            @pointerdown="onPalettePointerDown($event, agent.slug, agent.frontmatter.name)"
          >
            <div
              class="size-2 rounded-full shrink-0"
              :style="{ background: getAgentColor(agent.frontmatter.color) }"
            />
            <span class="text-[11px] truncate" style="color: var(--text-secondary);">
              {{ agent.frontmatter.name }}
            </span>
            <UIcon name="i-lucide-grip-vertical" class="size-3 ml-auto text-meta opacity-50" />
          </div>
          <div v-if="!filteredAgents.length" class="text-[11px] text-center py-4 text-meta">
            No agents found
          </div>
        </div>
        <p class="px-3 py-2 text-[10px] leading-snug" style="color: var(--text-disabled); border-top: 1px solid var(--border-subtle);">
          Drag an agent onto the canvas. Pull from the right dot to the next agent's left dot. The run follows those links. Backspace removes the selected step or link.
        </p>
      </div>

      <div class="flex-1 flex flex-col min-w-0 min-h-0">
        <div class="flex-1 flex min-h-0">
          <div ref="canvasEl" class="workflow-canvas graph-canvas relative flex-1 min-h-[300px]">
            <VueFlow
              ref="flowRef"
              v-model:nodes="flowNodes"
              v-model:edges="flowEdges"
              fit-view-on-init
              :min-zoom="0.3"
              :max-zoom="2"
              :nodes-draggable="!isRunning"
              :nodes-connectable="!isRunning"
              :edges-updatable="!isRunning"
              :connection-radius="36"
              snap-to-grid
              :snap-grid="[16, 16]"
              delete-key-code="Backspace"
              @nodes-change="onNodesChange"
              @connect="onConnect"
              @edge-update="onEdgeUpdate"
              @node-click="onNodeClick"
              @pane-click="() => { selectedId = null }"
              @node-drag-stop="onNodeDragStop"
            >
              <template #node-workflow="nodeProps">
                <WorkflowNode
                  :data="nodeProps.data"
                  :selected="nodeProps.selected"
                  @remove="removeStep(nodeProps.id)"
                />
              </template>

              <Controls position="bottom-right" />
              <MiniMap v-if="workflowSteps.length >= 5" position="top-right" />
            </VueFlow>

            <div
              v-if="!workflowSteps.length && workflow"
              class="absolute inset-0 flex items-center justify-center pointer-events-none"
            >
              <div class="text-center space-y-2 max-w-xs">
                <UIcon name="i-lucide-mouse-pointer-click" class="size-8 mx-auto" style="color: var(--text-disabled);" />
                <p class="text-[13px]" style="color: var(--text-tertiary);">
                  Drag agents from the list onto the canvas, then connect their dots.
                </p>
              </div>
            </div>
          </div>

          <aside
            v-if="workflow"
            class="nokey hidden md:flex w-[280px] shrink-0 flex-col gap-3 p-3 overflow-y-auto"
            style="border-left: 1px solid var(--border-subtle); background: var(--surface-raised);"
          >
            <template v-if="selectedStep">
              <div class="flex items-center justify-between gap-2">
                <div class="text-[11px] font-medium" style="color: var(--text-secondary);">Step {{ runSteps.findIndex(step => step.id === selectedStep!.id) + 1 }}</div>
                <button class="text-[10px]" style="color: var(--text-disabled);" @click="() => { selectedId = null }">Workflow</button>
              </div>
              <label class="flex items-center gap-2 text-[12px]" style="color: var(--text-secondary);">
                <input type="checkbox" :checked="selectedStep.enabled !== false" :disabled="isRunning" @change="setEnabled" />
                Include in the run
              </label>
              <label class="block space-y-1">
                <span class="text-[10px]" style="color: var(--text-disabled);">Label</span>
                <input v-model="selectedStep.label" class="field-input w-full text-[12px]" :disabled="isRunning" @input="syncSelectedNode" />
              </label>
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
              <label class="block space-y-1">
                <span class="text-[10px]" style="color: var(--text-disabled);">Receives</span>
                <select class="field-input w-full text-[12px]" :value="selectedStep.input || ''" :disabled="isRunning" @change="setStepField('input', ($event.target as HTMLSelectElement).value)">
                  <option value="">Workflow default</option>
                  <option v-for="mode in INPUT_MODES" :key="mode.value" :value="mode.value">{{ mode.label }}</option>
                </select>
              </label>
              <label class="block space-y-1">
                <span class="text-[10px]" style="color: var(--text-disabled);">After this step</span>
                <select class="field-input w-full text-[12px]" :value="selectedStep.pause || ''" :disabled="isRunning" @change="setStepField('pause', ($event.target as HTMLSelectElement).value)">
                  <option value="">Follow the workflow</option>
                  <option value="always">Pause for review</option>
                  <option value="never">Continue automatically</option>
                </select>
              </label>
              <label class="block space-y-1">
                <span class="text-[10px]" style="color: var(--text-disabled);">If this step fails</span>
                <select class="field-input w-full text-[12px]" :value="selectedStep.onFailure || 'stop'" :disabled="isRunning" @change="setStepField('onFailure', ($event.target as HTMLSelectElement).value)">
                  <option value="stop">Stop the workflow</option>
                  <option value="continue">Continue</option>
                </select>
              </label>
              <label class="block space-y-1">
                <span class="text-[10px]" style="color: var(--text-disabled);">Model</span>
                <select class="field-input w-full text-[12px]" :value="selectedStep.model || ''" :disabled="isRunning" @change="setStepField('model', ($event.target as HTMLSelectElement).value)">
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
                  max="20"
                  placeholder="10"
                  class="field-input w-full text-[12px]"
                  :disabled="isRunning"
                  @change="setMaxTurns"
                />
              </label>
              <div class="flex gap-2">
                <UButton label="Duplicate" icon="i-lucide-copy" size="xs" variant="soft" color="neutral" :disabled="isRunning" @click="duplicateStep(selectedStep.id)" />
                <UButton label="Remove" icon="i-lucide-trash-2" size="xs" color="error" variant="soft" :disabled="isRunning" @click="removeStep(selectedStep.id)" />
              </div>
            </template>
            <template v-else>
              <div class="text-[11px] font-medium" style="color: var(--text-secondary);">Workflow</div>
              <label class="flex items-center gap-2 text-[12px]" style="color: var(--text-secondary);">
                <input v-model="pauseBetweenSteps" type="checkbox" :disabled="isRunning" />
                Pause after each step
              </label>
              <label class="block space-y-1">
                <span class="text-[10px]" style="color: var(--text-disabled);">Default input</span>
                <select v-model="defaultInput" class="field-input w-full text-[12px]" :disabled="isRunning">
                  <option v-for="mode in INPUT_MODES" :key="mode.value" :value="mode.value">{{ mode.label }}</option>
                </select>
              </label>
              <p class="text-[10px] leading-snug" style="color: var(--text-disabled);">
                Click a step to choose its model, what it receives, and whether the run waits afterward. A step with several incoming links receives each of those results.
              </p>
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
        </div>

        <div v-if="execSteps.length > 0" class="p-4">
          <WorkflowExecutionLog
            :steps="execSteps"
            :workflow-steps="logSteps.length ? logSteps : runSteps"
            :current-step-index="currentStepIndex"
            :is-paused="isPaused"
            :is-complete="isComplete"
            @continue="continueWorkflow"
            @continue-with="continueWith"
            @respond="respondToStep"
            @stop="stop"
          />
        </div>
      </div>
    </div>

    <WorkflowRunModal
      :open="showRunModal"
      @update:open="showRunModal = $event"
      @start="startRun"
    />

    <UModal v-model:open="showMobileAgentPicker">
      <template #content>
        <div class="p-4 space-y-3 bg-overlay">
          <h3 class="text-page-title">Add Agent</h3>
          <input
            v-model="paletteSearch"
            placeholder="Search agents..."
            class="field-search w-full"
          />
          <div class="space-y-1 max-h-64 overflow-y-auto">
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
              <span class="text-[12px]" style="color: var(--text-secondary);">
                {{ agent.frontmatter.name }}
              </span>
            </button>
          </div>
          <div class="flex justify-end">
            <UButton label="Cancel" variant="ghost" color="neutral" size="sm" @click="() => { showMobileAgentPicker = false }" />
          </div>
        </div>
      </template>
    </UModal>

    <Teleport to="body">
      <div
        v-if="ghost"
        class="pointer-events-none fixed z-[90] rounded-lg px-2.5 py-1.5 text-[11px]"
        :style="{
          left: `${ghost.x + 14}px`,
          top: `${ghost.y + 14}px`,
          background: 'var(--surface-raised)',
          border: '1px solid var(--border-default)',
          color: 'var(--text-primary)',
        }"
      >
        {{ ghost.name }}
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.palette-agent {
  touch-action: none;
  user-select: none;
}

.workflow-canvas :deep(.vue-flow) {
  background: transparent;
}

.workflow-canvas :deep(.vue-flow__background) {
  background: transparent !important;
}
</style>
