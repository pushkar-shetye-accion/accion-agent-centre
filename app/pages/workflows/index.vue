<script setup lang="ts">
import type { WorkflowEdge, WorkflowRunSummary, WorkflowStep } from '~/types'
import { workflowTemplates } from '~/utils/workflowTemplates'
import { agentTemplates } from '~/utils/templates'
import { sequentialLinks } from '~/utils/workflowGraph'

const { workflows, loading, error, create } = useWorkflows()
const { listAll } = useWorkflowRuns()
const attentionRuns = ref<WorkflowRunSummary[]>([])
const { agents, create: createAgent } = useAgents()
const router = useRouter()
const toast = useToast()
const searchQuery = ref('')
const showCreateModal = ref(false)
const showTemplatesModal = ref(false)
useOpenCreate(() => { showCreateModal.value = true })
const creatingTemplate = ref<string | null>(null)
const newName = ref('')
const newDescription = ref('')
const creating = ref(false)

onMounted(async () => {
  try {
    attentionRuns.value = await listAll(50)
  } catch {
    attentionRuns.value = []
  }
})

const filteredWorkflows = computed(() => {
  if (!searchQuery.value) return workflows.value
  const q = searchQuery.value.toLowerCase()
  return workflows.value.filter(w =>
    w.name.toLowerCase().includes(q) ||
    w.description?.toLowerCase().includes(q) ||
    w.projectConfig?.projectName?.toLowerCase().includes(q),
  )
})

async function useWorkflowTemplate(templateId: string) {
  const template = workflowTemplates.find(t => t.id === templateId)
  if (!template) return
  creatingTemplate.value = templateId
  try {
    const keyToId = new Map<string, string>()
    const rawSteps: Array<{ id: string; key?: string; step: typeof template.steps[number]; agentSlug: string }> = []

    for (const step of template.steps) {
      let agent = step.agentSlug
        ? agents.value.find(a => a.slug === step.agentSlug)
        : undefined

      if (!agent && step.agentTemplateId) {
        const agentTemplate = agentTemplates.find(t => t.id === step.agentTemplateId)
        if (agentTemplate) {
          agent = agents.value.find(a => a.slug === agentTemplate.frontmatter.name)
          if (!agent) {
            agent = await createAgent({ frontmatter: { ...agentTemplate.frontmatter }, body: agentTemplate.body })
          }
        }
      }

      if (!agent) continue
      const id = crypto.randomUUID()
      if (step.key) keyToId.set(step.key, id)
      rawSteps.push({ id, key: step.key, step, agentSlug: agent.slug })
    }

    const steps: WorkflowStep[] = rawSteps.map(({ id, step, agentSlug }) => ({
      id,
      agentSlug,
      label: step.label,
      ...(step.phase ? { phase: step.phase } : {}),
      ...(step.position ? { position: step.position } : {}),
      ...(step.prompt ? { prompt: step.prompt } : {}),
      ...(step.skills?.length ? { skills: [...step.skills] } : {}),
      ...(step.input ? { input: step.input } : {}),
      ...(step.pause ? { pause: step.pause } : {}),
      ...(step.onFailure ? { onFailure: step.onFailure } : {}),
      ...(step.enabled === false ? { enabled: false } : {}),
      ...(step.model ? { model: step.model } : {}),
      ...(step.maxTurns ? { maxTurns: step.maxTurns } : {}),
      ...(step.review?.enabled
        ? {
            review: {
              enabled: true,
              mode: step.review.mode,
              ...(step.review.criteria?.length ? { criteria: [...step.review.criteria] } : {}),
              ...(step.review.reworkTargetKey && keyToId.has(step.review.reworkTargetKey)
                ? { reworkTargetStepId: keyToId.get(step.review.reworkTargetKey) }
                : {}),
              ...(step.review.maxReworkCycles !== undefined ? { maxReworkCycles: step.review.maxReworkCycles } : {}),
            },
          }
        : {}),
    }))

    const edges: WorkflowEdge[] = template.edges?.length
      ? template.edges.flatMap((link, idx) => {
          const source = keyToId.get(link.sourceKey)
          const target = keyToId.get(link.targetKey)
          if (!source || !target) return []
          return [{ id: `e-${source}-${target}-${idx}`, source, target }]
        })
      : sequentialLinks(steps).map((link, idx) => ({
          id: `e-${link.source}-${link.target}-${idx}`,
          ...link,
        }))

    const workflow = await create({
      name: template.name,
      description: template.description,
      steps,
      edges,
      ...(template.pauseBetweenSteps !== undefined ? { pauseBetweenSteps: template.pauseBetweenSteps } : {}),
      ...(template.defaultInput ? { defaultInput: template.defaultInput } : {}),
      ...(template.projectConfig ? { projectConfig: structuredClone(template.projectConfig) } : {}),
      ...(template.reviewPolicy ? { reviewPolicy: structuredClone(template.reviewPolicy) } : {}),
    })
    showTemplatesModal.value = false
    router.push(`/workflows/${workflow.slug}`)
  } catch (e: any) {
    toast.add({ title: 'Failed to create', description: e.data?.message || e.message, color: 'error' })
  } finally {
    creatingTemplate.value = null
  }
}

async function createBlank() {
  if (!newName.value.trim()) return
  creating.value = true
  try {
    const workflow = await create({
      name: newName.value.trim(),
      description: newDescription.value.trim(),
      steps: [],
    })
    showCreateModal.value = false
    newName.value = ''
    newDescription.value = ''
    router.push(`/workflows/${workflow.slug}`)
  } catch (e: any) {
    toast.add({ title: 'Failed to create', description: e.data?.message || e.message, color: 'error' })
  } finally {
    creating.value = false
  }
}
</script>

<template>
  <div>
    <PageHeader title="Workflows">
      <template #trailing>
        <span class="text-[12px] text-meta">{{ workflows.length }}</span>
      </template>
      <template #right>
        <UButton to="/workflows/history" label="Run History" icon="i-lucide-history" size="sm" variant="soft" />
        <UButton label="From Template" icon="i-lucide-layers" size="sm" variant="soft" @click="() => { showTemplatesModal = true }" />
        <UButton label="New Workflow" icon="i-lucide-plus" size="sm" @click="() => { showCreateModal = true }" />
      </template>
    </PageHeader>

    <div class="px-6 py-4">
      <p class="text-[13px] mb-4 leading-relaxed text-label">
        Chain agents together into configurable, project-aware multi-step pipelines with skills, Jira MCP integration, per-step automation, and review gates.
      </p>

      <div class="mb-5">
        <WorkflowAttention :runs="attentionRuns" />
      </div>

      <!-- Search -->
      <div v-if="workflows.length" class="mb-5">
        <input
          v-model="searchQuery"
          placeholder="Search workflows..."
          class="field-search max-w-xs"
        />
      </div>

      <!-- Error state -->
      <div
        v-if="error"
        class="rounded-xl px-4 py-3 mb-4 flex items-start gap-3"
        style="background: rgba(248, 113, 113, 0.06); border: 1px solid rgba(248, 113, 113, 0.12);"
      >
        <UIcon name="i-lucide-alert-circle" class="size-4 shrink-0 mt-0.5" style="color: var(--error);" />
        <span class="text-[12px]" style="color: var(--error);">{{ error }}</span>
      </div>

      <!-- Loading -->
      <div v-if="loading" class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        <SkeletonCard v-for="i in 3" :key="i" />
      </div>

      <!-- Workflow grid -->
      <div v-else-if="filteredWorkflows.length" class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        <WorkflowCard
          v-for="workflow in filteredWorkflows"
          :key="workflow.slug"
          :workflow="workflow"
        />
      </div>

      <!-- Empty state: search miss -->
      <div v-else-if="searchQuery" class="flex flex-col items-center justify-center py-16 space-y-3">
        <p class="text-[13px] text-label">No workflows match your search.</p>
      </div>

      <!-- Empty state: no workflows — show templates -->
      <div v-else class="space-y-5">
        <div class="text-center py-8 space-y-2">
          <div class="flex justify-center">
            <div
              class="size-12 rounded-xl flex items-center justify-center"
              style="background: var(--accent-muted); border: 1px solid rgba(229, 169, 62, 0.15);"
            >
              <UIcon name="i-lucide-git-branch" class="size-6" style="color: var(--accent);" />
            </div>
          </div>
          <h3 class="text-[18px] font-semibold tracking-tight" style="color: var(--text-primary); font-family: var(--font-display);">Chain your agents together</h3>
          <p class="text-[13px] text-label max-w-md mx-auto">
            Create workflows that pass work from one agent to the next. Start from a template or create your own.
          </p>
        </div>

        <h4 class="text-section-label">Templates</h4>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <button
            v-for="template in workflowTemplates"
            :key="template.id"
            class="rounded-lg p-4 text-left hover-lift focus-ring relative overflow-hidden group bg-card border border-subtle"
            :disabled="creatingTemplate !== null"
            @click="useWorkflowTemplate(template.id)"
          >
            <div class="flex items-center gap-2.5 mb-2">
              <UIcon :name="template.icon" class="size-4 shrink-0 text-label" />
              <span class="text-[13px] font-medium">{{ template.name }}</span>
              <UIcon
                v-if="creatingTemplate === template.id"
                name="i-lucide-loader-2"
                class="size-3.5 ml-auto animate-spin text-meta"
              />
            </div>
            <p class="text-[12px] text-label leading-relaxed line-clamp-2">
              {{ template.description }}
            </p>
            <div class="flex flex-wrap items-center gap-1 mt-2">
              <span
                v-for="(step, idx) in template.steps.slice(0, 4)"
                :key="idx"
                class="text-[10px] font-mono text-meta"
              >
                {{ step.label }}<span v-if="idx < Math.min(template.steps.length, 4) - 1" class="mx-1" style="color: var(--text-disabled);">-></span>
              </span>
              <span v-if="template.steps.length > 4" class="text-[10px] font-mono text-meta">
                +{{ template.steps.length - 4 }} more
              </span>
            </div>
          </button>
        </div>

        <div class="text-center">
          <UButton label="Or create from scratch" variant="ghost" size="sm" @click="() => { showCreateModal = true }" />
        </div>
      </div>
    </div>

    <!-- Templates modal -->
    <UModal v-model:open="showTemplatesModal">
      <template #content>
        <div class="p-6 space-y-4 bg-overlay">
          <h3 class="text-page-title">Start from Template</h3>
          <p class="text-[12px] text-label">
            Create a project-specific workflow pre-wired with existing agents, skills, Jira MCP, and review gates.
          </p>
          <div class="space-y-2.5 max-h-[60vh] overflow-y-auto">
            <button
              v-for="template in workflowTemplates"
              :key="template.id"
              class="w-full rounded-lg p-3.5 text-left hover-lift focus-ring bg-card border border-subtle"
              :disabled="creatingTemplate !== null"
              @click="useWorkflowTemplate(template.id)"
            >
              <div class="flex items-center gap-2.5 mb-1">
                <UIcon :name="template.icon" class="size-4 shrink-0" style="color: var(--accent);" />
                <span class="text-[13px] font-medium" style="color: var(--text-primary);">{{ template.name }}</span>
                <span class="text-[10px] font-mono text-meta ml-auto">{{ template.steps.length }} steps</span>
                <UIcon
                  v-if="creatingTemplate === template.id"
                  name="i-lucide-loader-2"
                  class="size-3.5 animate-spin text-meta"
                />
              </div>
              <p class="text-[11px] text-label leading-relaxed">
                {{ template.description }}
              </p>
            </button>
          </div>
          <div class="flex justify-end">
            <UButton label="Close" variant="ghost" color="neutral" size="sm" @click="() => { showTemplatesModal = false }" />
          </div>
        </div>
      </template>
    </UModal>

    <!-- Create modal -->
    <UModal v-model:open="showCreateModal">
      <template #content>
        <div class="p-6 space-y-4 bg-overlay">
          <h3 class="text-page-title">New Workflow</h3>
          <form class="space-y-3" @submit.prevent="createBlank">
            <div>
              <label class="text-[12px] font-medium text-label block mb-1">Name</label>
              <input
                v-model="newName"
                placeholder="My Workflow"
                class="field-input w-full"
                required
              />
            </div>
            <div>
              <label class="text-[12px] font-medium text-label block mb-1">Description</label>
              <input
                v-model="newDescription"
                placeholder="What does this workflow do?"
                class="field-input w-full"
              />
            </div>
            <div class="flex justify-end gap-2 pt-2">
              <UButton label="Cancel" variant="ghost" color="neutral" size="sm" @click="() => { showCreateModal = false }" />
              <UButton type="submit" label="Create" size="sm" :loading="creating" :disabled="!newName.trim()" />
            </div>
          </form>
        </div>
      </template>
    </UModal>
  </div>
</template>
