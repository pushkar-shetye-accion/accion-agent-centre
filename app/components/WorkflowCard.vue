<script setup lang="ts">
import type { Workflow } from '~/types'
import { getAgentColor } from '~/utils/colors'

const props = defineProps<{ workflow: Workflow }>()
const { agents } = useAgents()
const { remove, update, create } = useWorkflows()
const toast = useToast()
const router = useRouter()

async function cloneWorkflow() {
  try {
    const created = await create({
      name: `${props.workflow.name} copy`,
      description: props.workflow.description,
      steps: props.workflow.steps,
      ...(props.workflow.edges ? { edges: props.workflow.edges } : {}),
      ...(props.workflow.pauseBetweenSteps !== undefined ? { pauseBetweenSteps: props.workflow.pauseBetweenSteps } : {}),
      ...(props.workflow.defaultInput ? { defaultInput: props.workflow.defaultInput } : {}),
      ...(props.workflow.projectConfig ? { projectConfig: props.workflow.projectConfig } : {}),
      ...(props.workflow.reviewPolicy ? { reviewPolicy: props.workflow.reviewPolicy } : {}),
    })
    toast.add({ title: 'Workflow cloned', color: 'success' })
    await router.push(`/workflows/${created.slug}`)
  } catch (e: any) {
    toast.add({ title: 'Could not clone workflow', description: e.data?.message || e.message, color: 'error' })
  }
}

async function renameWorkflow(next: string) {
  await update(props.workflow.slug, {
    name: next,
    description: props.workflow.description,
    steps: props.workflow.steps,
    ...(props.workflow.edges !== undefined ? { edges: props.workflow.edges } : {}),
  })
}

const stepAgents = computed(() => {
  return props.workflow.steps.map(s => agents.value.find(a => a.slug === s.agentSlug))
})

const reviewGateCount = computed(() =>
  props.workflow.steps.filter(s => s.review?.enabled).length,
)

const skillCount = computed(() => {
  const unique = new Set<string>()
  for (const s of props.workflow.steps) {
    for (const sk of s.skills || []) unique.add(sk)
  }
  return unique.size
})

function timeAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(ms / 60000)
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}
</script>

<template>
  <NuxtLink
    :to="`/workflows/${workflow.slug}`"
    class="block rounded-xl p-4 transition-all duration-150 focus-ring group"
    style="background: var(--surface-raised); border: 1px solid var(--border-subtle);"
    @mouseenter="($event.currentTarget as HTMLElement).style.borderColor = 'var(--border-default)'"
    @mouseleave="($event.currentTarget as HTMLElement).style.borderColor = 'var(--border-subtle)'"
  >
    <div class="flex items-start gap-3">
      <div
        class="size-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
        style="background: var(--accent-muted); border: 1px solid rgba(229, 169, 62, 0.15);"
      >
        <UIcon name="i-lucide-git-branch" class="size-4" style="color: var(--accent);" />
      </div>
      <div class="flex-1 min-w-0">
        <div class="text-[13px] font-medium truncate" style="color: var(--text-primary);">{{ workflow.name }}</div>
        <div class="text-[11px] mt-0.5 line-clamp-2" style="color: var(--text-tertiary);">
          {{ workflow.description || 'No description' }}
        </div>
      </div>
      <button
        type="button"
        class="p-1 rounded-md hover-bg"
        title="Clone workflow"
        aria-label="Clone workflow"
        @click.prevent.stop="cloneWorkflow"
      >
        <UIcon name="i-lucide-copy" class="size-3.5 text-meta" />
      </button>
      <RenameButton
        :label="workflow.name"
        kind="workflow"
        detail="The file name becomes a lowercase version of this name. The agents in its steps stay."
        :action="renameWorkflow"
      />
      <DeleteButton
        :label="workflow.name"
        kind="workflow"
        detail="will be removed. The agents in its steps stay."
        :action="() => remove(workflow.slug)"
      />
    </div>

    <div
      v-if="workflow.projectConfig?.projectName || workflow.projectConfig?.jira?.enabled || reviewGateCount || skillCount"
      class="flex flex-wrap items-center gap-1.5 mt-2.5"
    >
      <span
        v-if="workflow.projectConfig?.projectName"
        class="text-[10px] font-mono px-1.5 py-0.5 rounded"
        style="background: var(--surface-base); border: 1px solid var(--border-subtle); color: var(--text-secondary);"
      >
        {{ workflow.projectConfig.projectName }}
      </span>
      <span
        v-if="workflow.projectConfig?.jira?.enabled"
        class="text-[10px] font-mono px-1.5 py-0.5 rounded"
        style="background: rgba(59, 130, 246, 0.12); color: #60a5fa;"
      >
        Jira MCP{{ workflow.projectConfig.jira.projectKey ? ` · ${workflow.projectConfig.jira.projectKey}` : '' }}
      </span>
      <span
        v-if="reviewGateCount"
        class="text-[10px] font-mono px-1.5 py-0.5 rounded"
        style="background: rgba(229, 169, 62, 0.12); color: var(--accent);"
      >
        {{ reviewGateCount }} review gate{{ reviewGateCount === 1 ? '' : 's' }}
      </span>
      <span
        v-if="skillCount"
        class="text-[10px] font-mono px-1.5 py-0.5 rounded"
        style="background: var(--surface-base); color: var(--text-tertiary);"
      >
        {{ skillCount }} skill{{ skillCount === 1 ? '' : 's' }}
      </span>
    </div>

    <div class="flex items-center gap-2 mt-3 pt-3" style="border-top: 1px solid var(--border-subtle);">
      <div class="flex -space-x-1">
        <div
          v-for="(agent, idx) in stepAgents.slice(0, 5)"
          :key="idx"
          class="size-5 rounded-full flex items-center justify-center text-[8px] font-bold"
          :style="{ background: agent ? getAgentColor(agent.frontmatter.color) + '30' : 'var(--badge-subtle-bg)', color: agent ? getAgentColor(agent.frontmatter.color) : 'var(--text-disabled)', border: '2px solid var(--surface-raised)', zIndex: 10 - idx }"
        >
          {{ idx + 1 }}
        </div>
      </div>
      <span class="text-[10px]" style="color: var(--text-disabled);">{{ workflow.steps.length }} step{{ workflow.steps.length === 1 ? '' : 's' }}</span>
      <ClientOnly>
        <button
          type="button"
          class="text-[10px] ml-auto hover:underline"
          style="color: var(--text-disabled);"
          @click.prevent.stop="navigateTo(`/workflows/history?workflow=${encodeURIComponent(workflow.slug)}`)"
        >
          {{ workflow.lastRunAt ? `Last run ${timeAgo(workflow.lastRunAt)}` : 'Run history' }}
        </button>
      </ClientOnly>
    </div>
  </NuxtLink>
</template>
