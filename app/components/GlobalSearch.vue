<script setup lang="ts">
import { getAgentColor } from '~/utils/colors'
import { getModelBadgeClasses } from '~/utils/models'
import { ENTITY_ICONS, NAV_ITEMS } from '~/utils/brand'

const router = useRouter()
const { agents } = useAgents()
const { commands } = useCommands()
const { plugins } = usePlugins()
const { skills } = useSkills()

const open = useState('command-palette-open', () => false)
const query = ref('')
const selectedIndex = ref(0)

const actions = [
  { type: 'Create', label: 'New agent', sublabel: 'Open the agent creator', to: '/agents?create=1', icon: 'i-lucide-plus' },
  { type: 'Create', label: 'New command', sublabel: 'Open the command creator', to: '/commands?create=1', icon: 'i-lucide-plus' },
  { type: 'Create', label: 'New skill', sublabel: 'Open the skill creator', to: '/skills?create=1', icon: 'i-lucide-plus' },
  { type: 'Create', label: 'New workflow', sublabel: 'Open the workflow creator', to: '/workflows?create=1', icon: 'i-lucide-plus' },
  ...NAV_ITEMS.map(item => ({
    type: 'Go',
    label: item.label,
    sublabel: item.to,
    to: item.to,
    icon: item.icon,
  })),
]

const results = computed(() => {
  const q = query.value.toLowerCase().trim()
  if (!q) return actions.slice(0, 10)

  const items: { type: string; label: string; sublabel: string; to: string; icon: string; color?: string; model?: string }[] = actions.filter(action =>
    action.label.toLowerCase().includes(q) || action.sublabel.toLowerCase().includes(q)
  )

  for (const agent of agents.value) {
    if (agent.frontmatter.name.toLowerCase().includes(q) || agent.frontmatter.description?.toLowerCase().includes(q)) {
      items.push({
        type: 'Agent',
        label: agent.frontmatter.name,
        sublabel: agent.frontmatter.description || '',
        to: `/agents/${agent.slug}`,
        icon: ENTITY_ICONS.agent,
        color: getAgentColor(agent.frontmatter.color),
        model: agent.frontmatter.model,
      })
    }
  }

  for (const cmd of commands.value) {
    if (cmd.frontmatter.name.toLowerCase().includes(q) || cmd.frontmatter.description?.toLowerCase().includes(q)) {
      items.push({
        type: 'Command',
        label: `/${cmd.frontmatter.name}`,
        sublabel: cmd.frontmatter.description || '',
        to: `/commands/${cmd.slug}`,
        icon: ENTITY_ICONS.command,
      })
    }
  }

  for (const skill of skills.value) {
    if (skill.frontmatter.name.toLowerCase().includes(q) || skill.frontmatter.description?.toLowerCase().includes(q)) {
      items.push({
        type: 'Skill',
        label: skill.frontmatter.name,
        sublabel: skill.frontmatter.description || '',
        to: `/skills/${skill.slug}`,
        icon: ENTITY_ICONS.skill,
      })
    }
  }

  for (const plugin of plugins.value) {
    if (plugin.name.toLowerCase().includes(q) || plugin.description?.toLowerCase().includes(q)) {
      items.push({
        type: 'Plugin',
        label: plugin.name,
        sublabel: plugin.description || '',
        to: `/plugins/${encodeURIComponent(plugin.id)}`,
        icon: ENTITY_ICONS.plugin,
      })
    }
  }

  return items.slice(0, 12)
})

watch(query, () => { selectedIndex.value = 0 })

function navigate(to: string) {
  router.push(to)
  open.value = false
  query.value = ''
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    selectedIndex.value = Math.min(selectedIndex.value + 1, results.value.length - 1)
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    selectedIndex.value = Math.max(selectedIndex.value - 1, 0)
  } else if (e.key === 'Enter' && results.value[selectedIndex.value]) {
    e.preventDefault()
    navigate(results.value[selectedIndex.value].to)
  }
}

// Global Cmd+K
if (import.meta.client) {
  const handler = (e: KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
      e.preventDefault()
      open.value = !open.value
      if (!open.value) query.value = ''
    }
  }
  onMounted(() => document.addEventListener('keydown', handler))
  onUnmounted(() => document.removeEventListener('keydown', handler))
}
</script>

<template>
  <UModal v-model:open="open">
    <template #content>
      <div style="min-height: 120px; max-height: 420px;" class="bg-overlay rounded-xl overflow-hidden flex flex-col">
        <!-- Search input -->
        <div class="flex items-center gap-3 px-4 py-3" style="border-bottom: 1px solid var(--border-subtle);">
          <UIcon name="i-lucide-search" class="size-4 shrink-0 text-meta" />
          <input
            v-model="query"
            class="flex-1 bg-transparent text-[13px] outline-none"
            placeholder="Search, jump, or create..."
            autofocus
            @keydown="onKeydown"
          />
          <kbd class="text-[10px] font-mono px-1.5 py-0.5 rounded badge badge-subtle">ESC</kbd>
        </div>

        <!-- Results -->
        <div class="flex-1 overflow-auto py-1">
          <div v-if="query && !results.length" class="flex flex-col items-center justify-center py-8">
            <p class="text-[13px] text-label">No results found</p>
          </div>

          <button
            v-for="(result, idx) in results"
            :key="result.to"
            class="w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors"
            :style="{
              background: idx === selectedIndex ? 'var(--surface-hover)' : 'transparent',
            }"
            @mouseenter="selectedIndex = idx"
            @click="navigate(result.to)"
          >
            <div
              v-if="result.color"
              class="size-2 rounded-full shrink-0"
              :style="{ background: result.color }"
            />
            <UIcon v-else :name="result.icon" class="size-4 shrink-0 text-meta" />

            <span class="font-mono text-[13px] font-medium w-40 shrink-0 truncate">
              {{ result.label }}
            </span>

            <span
              v-if="result.model"
              class="text-[10px] font-mono font-medium px-1 py-px rounded-full shrink-0"
              :class="[getModelBadgeClasses(result.model).bg, getModelBadgeClasses(result.model).text]"
            >
              {{ result.model }}
            </span>

            <span class="flex-1 text-[12px] truncate text-label">
              {{ result.sublabel }}
            </span>

            <span class="text-[10px] font-mono shrink-0 text-meta">
              {{ result.type }}
            </span>
          </button>
        </div>
      </div>
    </template>
  </UModal>
</template>
