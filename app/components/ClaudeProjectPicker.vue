<script setup lang="ts">
import type { ClaudeDesktopProject } from '~/types'

const props = defineProps<{
  disabled?: boolean
  selectedProjectId?: string
  selectedDir?: string
}>()

const emit = defineEmits<{
  select: [project: ClaudeDesktopProject, folderPath?: string]
}>()

const projects = ref<ClaudeDesktopProject[]>([])
const loading = ref(false)
const error = ref('')
const open = ref(false)
const query = ref('')
const searchEl = ref<HTMLInputElement | null>(null)
const detailsOpen = ref(false)

const selected = computed(() => projects.value.find(project => project.id === props.selectedProjectId) || null)

const filtered = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return projects.value
  const named: ClaudeDesktopProject[] = []
  const byFolder: ClaudeDesktopProject[] = []
  for (const project of projects.value) {
    if (project.name.toLowerCase().includes(q)) named.push(project)
    else if (project.folders.some(folder => folder.name.toLowerCase().includes(q) || folder.path.toLowerCase().includes(q))) byFolder.push(project)
  }
  return [...named, ...byFolder]
})

async function load() {
  loading.value = true
  error.value = ''
  try {
    const res = await $fetch<{ projects: ClaudeDesktopProject[] }>('/api/claude/desktop-projects')
    projects.value = res.projects || []
  } catch {
    error.value = 'Could not read Claude projects'
    projects.value = []
  } finally {
    loading.value = false
  }
}

function preferredFolder(project: ClaudeDesktopProject) {
  const current = props.selectedDir?.replace(/\/+$/, '')
  if (current && project.folders.some(folder => current === folder.path || current.startsWith(`${folder.path}/`))) {
    return current
  }
  return project.folders.find(folder => folder.exists)?.path
    || project.folders[0]?.path
}

function chooseProject(project: ClaudeDesktopProject) {
  if (props.disabled) return
  emit('select', project, preferredFolder(project))
  open.value = false
  query.value = ''
}

watch(open, async (isOpen) => {
  if (!isOpen) {
    query.value = ''
    return
  }
  await nextTick()
  searchEl.value?.focus()
})

onMounted(() => {
  void load()
})

defineExpose({ reload: load })
</script>

<template>
  <div class="space-y-2">
    <div class="flex items-center justify-between gap-2">
      <span class="text-[10px]" style="color: var(--text-disabled);">Claude project</span>
      <button
        type="button"
        class="text-[10px] hover:underline"
        style="color: var(--text-tertiary);"
        :disabled="loading || disabled"
        @click="load"
      >
        {{ loading ? 'Reading…' : 'Refresh' }}
      </button>
    </div>

    <p v-if="error" class="text-[11px]" style="color: var(--text-tertiary);">{{ error }}</p>
    <p v-else-if="!loading && !projects.length" class="text-[11px]" style="color: var(--text-tertiary);">
      No Claude projects found on this Mac.
    </p>

    <UPopover v-else v-model:open="open" :ui="{ width: 'w-[280px]' }">
      <button
        type="button"
        class="field-input field-select w-full text-left text-[12px] flex items-center gap-2"
        :disabled="disabled || loading"
        :aria-expanded="open"
        aria-haspopup="listbox"
      >
        <span class="min-w-0 flex-1 truncate" :style="{ color: selected ? 'var(--text-primary)' : 'var(--text-disabled)' }">
          {{ selected ? selected.name : 'Select a Claude project' }}
        </span>
        <span v-if="selected" class="shrink-0 text-[10px] pr-4" style="color: var(--text-disabled);">
          {{ selected.folders.length }} {{ selected.folders.length === 1 ? 'folder' : 'folders' }}
        </span>
      </button>

      <template #content>
        <div class="p-2 space-y-2">
          <input
            v-if="projects.length > 5"
            ref="searchEl"
            v-model="query"
            placeholder="Search projects or folders"
            class="field-search w-full text-[12px]"
          />
          <div class="max-h-56 overflow-y-auto space-y-0.5" role="listbox" aria-label="Claude projects">
            <button
              v-for="project in filtered"
              :key="project.id"
              type="button"
              role="option"
              class="w-full text-left rounded-md px-2 py-1.5 hover-bg flex items-center justify-between gap-2"
              :aria-selected="project.id === selectedProjectId"
              :style="project.id === selectedProjectId ? 'background: var(--accent-muted);' : ''"
              @click="chooseProject(project)"
            >
              <span class="min-w-0 truncate text-[12px]" style="color: var(--text-primary);">{{ project.name }}</span>
              <span class="shrink-0 text-[10px]" style="color: var(--text-disabled);">
                {{ project.folders.length }} {{ project.folders.length === 1 ? 'folder' : 'folders' }}
              </span>
            </button>
            <p v-if="!filtered.length" class="text-[11px] px-2 py-3 text-center" style="color: var(--text-tertiary);">
              No matching projects
            </p>
          </div>
        </div>
      </template>
    </UPopover>

    <p v-if="selected" class="text-[10px] leading-relaxed" style="color: var(--text-tertiary);">
      Workflow agents run inside this Claude project and can read its folders, memory, chats, and local project files. Commands start in the working folder.
    </p>

    <div v-if="selected && (selected.links.length || selected.memoryFiles.length || selected.instructionsPreview)" class="space-y-1">
      <button
        type="button"
        class="text-[10px] hover:underline"
        style="color: var(--text-tertiary);"
        :aria-expanded="detailsOpen"
        @click="detailsOpen = !detailsOpen"
      >
        {{ detailsOpen ? 'Hide project details' : 'Project details' }}
      </button>
      <div v-if="detailsOpen" class="space-y-1.5 rounded-lg p-2" style="background: var(--surface-base); border: 1px solid var(--border-subtle);">
        <div v-if="selected.links.length" class="space-y-0.5">
          <div class="text-[10px]" style="color: var(--text-disabled);">Links</div>
          <div v-for="link in selected.links" :key="link.url" class="text-[10px] truncate" style="color: var(--text-secondary);" :title="link.title">
            {{ link.title }}
          </div>
        </div>
        <div v-if="selected.memoryFiles.length">
          <div class="text-[10px]" style="color: var(--text-disabled);">Memory</div>
          <div class="text-[10px]" style="color: var(--text-secondary);">{{ selected.memoryFiles.join(', ') }}</div>
        </div>
        <p v-if="selected.instructionsPreview" class="text-[10px] leading-relaxed" style="color: var(--text-tertiary);">
          {{ selected.instructionsPreview }}
        </p>
      </div>
    </div>
  </div>
</template>
