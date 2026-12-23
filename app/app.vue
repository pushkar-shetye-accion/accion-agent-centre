<script setup lang="ts">
const route = useRoute()
const { claudeDir, exists: claudeDirExists, load: loadConfig } = useClaudeDir()
const { fetchAll: fetchAgents, agents } = useAgents()
const { fetchAll: fetchCommands, commands } = useCommands()
const { fetchAll: fetchPlugins, plugins } = usePlugins()
const { fetchAll: fetchSkills, skills } = useSkills()
const { fetchAll: fetchWorkflows, workflows } = useWorkflows()
const { fetchServers, servers: mcpServers } = useMCP()
const { styles, fetchStyles } = useOutputStyles()

const initialized = ref(false)
const sidebarCollapsed = useState('sidebar-collapsed', () => false)
const paletteOpen = useState('command-palette-open', () => false)
const shortcutHelpOpen = useState('shortcut-help-open', () => false)
const { isPanelOpen: chatOpen } = useChat()
const { workingDir, displayPath, setWorkingDir, clearWorkingDir } = useWorkingDir()
const { density } = useAppearance()
const { recent } = useRecentPlaces()

const showWorkingDirPopover = ref(false)
const workingDirInput = ref('')
const dirSuggestions = ref<{ name: string; path: string; hasChildren: boolean }[]>([])
const selectedSuggestionIdx = ref(-1)
let debounceTimer: ReturnType<typeof setTimeout> | null = null

function openWorkingDirPopover() {
  workingDirInput.value = workingDir.value
  dirSuggestions.value = []
  selectedSuggestionIdx.value = -1
  showWorkingDirPopover.value = true
  if (workingDirInput.value) fetchDirSuggestions(workingDirInput.value)
}

function saveWorkingDir() {
  setWorkingDir(workingDirInput.value)
  showWorkingDirPopover.value = false
  dirSuggestions.value = []
}

async function fetchDirSuggestions(path: string) {
  if (!path) { dirSuggestions.value = []; return }
  try {
    const data = await $fetch<{ directories: typeof dirSuggestions.value }>('/api/directories', { query: { path } })
    dirSuggestions.value = data.directories
    selectedSuggestionIdx.value = -1
  } catch {
    dirSuggestions.value = []
  }
}

function onDirInput() {
  if (debounceTimer) clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => fetchDirSuggestions(workingDirInput.value), 150)
}

function selectSuggestion(suggestion: { name: string; path: string; hasChildren: boolean }) {
  workingDirInput.value = suggestion.path
  selectedSuggestionIdx.value = -1
  if (suggestion.hasChildren) {
    fetchDirSuggestions(suggestion.path)
  } else {
    dirSuggestions.value = []
  }
}

function onDirKeydown(e: KeyboardEvent) {
  if (!dirSuggestions.value.length) {
    if (e.key === 'Enter') { e.preventDefault(); saveWorkingDir() }
    return
  }
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    selectedSuggestionIdx.value = Math.min(selectedSuggestionIdx.value + 1, dirSuggestions.value.length - 1)
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    selectedSuggestionIdx.value = Math.max(selectedSuggestionIdx.value - 1, -1)
  } else if (e.key === 'Enter') {
    e.preventDefault()
    if (selectedSuggestionIdx.value >= 0) {
      selectSuggestion(dirSuggestions.value[selectedSuggestionIdx.value]!)
    } else {
      saveWorkingDir()
    }
  } else if (e.key === 'Escape') {
    dirSuggestions.value = []
    selectedSuggestionIdx.value = -1
  }
}

function isTypingTarget(target: EventTarget | null) {
  const el = target as HTMLElement | null
  if (!el) return false
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable
}

if (import.meta.client) {
  const onKeydown = (e: KeyboardEvent) => {
    const meta = e.metaKey || e.ctrlKey
    if (meta && e.key.toLowerCase() === 'j') {
      e.preventDefault()
      chatOpen.value = !chatOpen.value
    } else if (meta && e.key.toLowerCase() === 'b') {
      e.preventDefault()
      sidebarCollapsed.value = !sidebarCollapsed.value
    } else if (meta && e.key === '/') {
      e.preventDefault()
      shortcutHelpOpen.value = !shortcutHelpOpen.value
    } else if (e.key === '?' && !meta && !e.altKey && !isTypingTarget(e.target)) {
      e.preventDefault()
      shortcutHelpOpen.value = true
    }
  }
  onMounted(() => document.addEventListener('keydown', onKeydown))
  onUnmounted(() => document.removeEventListener('keydown', onKeydown))
}

onMounted(async () => {
  await loadConfig()
  await Promise.all([fetchAgents(), fetchCommands(), fetchPlugins(), fetchSkills(), fetchWorkflows(), fetchServers()])
  initialized.value = true
})

const pageLabel = computed(() => {
  const matches = NAV_ITEMS.filter(item => isActive(item.to))
  return matches.sort((a, b) => b.to.length - a.to.length)[0]?.label || PRODUCT_SHORT
})

function isActive(to: string) {
  if (to === '/') return route.path === '/'
  if (to === '/workflows') {
    return route.path === '/workflows' || (route.path.startsWith('/workflows/') && !route.path.startsWith('/workflows/history'))
  }
  // Exact match or sub-route
  return route.path === to || route.path.startsWith(to + '/')
}

function badgeFor(to: string) {
  if (to === '/agents') return agents.value.length || null
  if (to === '/commands') return commands.value.length || null
  if (to === '/skills') return skills.value.length || null
  if (to === '/plugins') return plugins.value.length || null
  if (to === '/workflows') return workflows.value.length || null
  if (to === '/mcp') return mcpServers.value.length || null
  return null
}
</script>

<template>
  <UApp>
    <div class="flex h-screen flex-col overflow-hidden" style="background: var(--surface-base);">
      <header class="accion-chrome app-titlebar shrink-0" data-tauri-drag-region>
        <div class="flex items-center gap-3 px-4" :class="density === 'compact' ? 'h-11' : 'h-14'">
          <NuxtLink to="/" class="flex items-center gap-2.5 shrink-0 no-drag">
            <BrandMark :size="22" />
            <span class="text-[15px] font-semibold tracking-tight" style="font-family: var(--font-display);">{{ PRODUCT_SHORT }}</span>
          </NuxtLink>

          <button
            class="chrome-search no-drag mx-auto"
            @click="paletteOpen = true"
          >
            <UIcon name="i-lucide-search" class="size-3.5 shrink-0" />
            <span class="flex-1 text-left truncate">Find an agent, command, or skill</span>
            <kbd>⌘K</kbd>
          </button>

          <div class="flex items-center gap-1 shrink-0 no-drag">
            <UPopover v-model:open="showWorkingDirPopover" :ui="{ width: 'w-[280px]' }">
              <button class="chrome-tool max-w-[180px]" title="Project directory" @click="openWorkingDirPopover">
                <UIcon name="i-lucide-folder-open" class="size-3.5 shrink-0" />
                <span class="truncate font-mono text-[11px]">{{ workingDir ? displayPath : 'Project' }}</span>
              </button>
              <template #content>
                <div class="p-3 space-y-3">
                  <div class="text-[13px] font-semibold" style="color: var(--text-primary);">Project directory</div>
                  <p class="text-[11px] leading-relaxed" style="color: var(--text-secondary);">
                    Chat and the CLI run inside this folder.
                  </p>
                  <div class="flex gap-2">
                    <input
                      v-model="workingDirInput"
                      class="field-input min-w-0 flex-1 text-[12px] font-mono"
                      placeholder="/path/to/your/project"
                      autocomplete="off"
                      @input="onDirInput"
                      @keydown="onDirKeydown"
                    />
                    <FolderPickButton
                      compact
                      prompt="Select the project folder"
                      @pick="(path) => { workingDirInput = path; dirSuggestions = [] }"
                    />
                  </div>
                  <div
                    v-if="dirSuggestions.length"
                    class="rounded-lg overflow-hidden max-h-[200px] overflow-y-auto"
                    style="border: 1px solid var(--border-subtle); background: var(--surface-raised);"
                  >
                    <button
                      v-for="(suggestion, idx) in dirSuggestions"
                      :key="suggestion.path"
                      type="button"
                      class="w-full flex items-center gap-2 px-3 py-1.5 text-left"
                      :style="{
                        background: idx === selectedSuggestionIdx ? 'var(--accent-muted)' : 'transparent',
                        color: idx === selectedSuggestionIdx ? 'var(--text-primary)' : 'var(--text-secondary)',
                      }"
                      @click="selectSuggestion(suggestion)"
                      @mouseenter="selectedSuggestionIdx = idx"
                    >
                      <UIcon :name="suggestion.hasChildren ? 'i-lucide-folder' : 'i-lucide-folder-dot'" class="size-3.5 shrink-0" />
                      <span class="text-[11px] font-mono truncate">{{ suggestion.name }}</span>
                    </button>
                  </div>
                  <div class="flex items-center justify-between">
                    <button
                      v-if="workingDir"
                      class="text-[11px] font-medium px-2 py-1 rounded hover-bg"
                      style="color: var(--error);"
                      @click="clearWorkingDir(); showWorkingDirPopover = false"
                    >
                      Clear
                    </button>
                    <div v-else />
                    <UButton label="Save" size="xs" @click="saveWorkingDir" />
                  </div>
                </div>
              </template>
            </UPopover>

            <button
              class="chrome-tool"
              :class="{ 'chrome-tool-on': chatOpen }"
              title="Assistant (⌘J)"
              @click="chatOpen = !chatOpen"
            >
              Ask
            </button>

            <UPopover :ui="{ width: 'w-[240px]' }">
              <button class="chrome-icon" title="Appearance">
                <UIcon name="i-lucide-swatch-book" class="size-4" />
              </button>
              <template #content>
                <div class="p-3">
                  <AppearancePanel />
                </div>
              </template>
            </UPopover>

            <button class="chrome-icon" title="Shortcuts" @click="shortcutHelpOpen = true">
              <UIcon name="i-lucide-keyboard" class="size-4" />
            </button>

            <button class="chrome-icon" :title="sidebarCollapsed ? 'Show links' : 'Hide links'" @click="sidebarCollapsed = !sidebarCollapsed">
              <UIcon :name="sidebarCollapsed ? 'i-lucide-chevron-down' : 'i-lucide-chevron-up'" class="size-4" />
            </button>
          </div>
        </div>

        <nav v-show="!sidebarCollapsed" class="flex flex-wrap items-center gap-x-0.5 gap-y-1 px-3 pb-2">
          <template v-for="(section, sectionIndex) in NAV_SECTIONS" :key="section.label">
            <span v-if="sectionIndex" class="chrome-slash">/</span>
            <NuxtLink
              v-for="link in section.items"
              :key="link.to"
              :to="link.to"
              class="chrome-link"
              :class="{ 'chrome-active': isActive(link.to) }"
            >
              {{ link.label }}
              <sup v-if="badgeFor(link.to)" class="chrome-count">{{ badgeFor(link.to) }}</sup>
            </NuxtLink>
          </template>
          <UPopover v-if="recent.length">
            <button class="chrome-link">Recent</button>
            <template #content>
              <div class="py-1 min-w-[200px]">
                <NuxtLink
                  v-for="place in recent"
                  :key="place.path"
                  :to="place.path"
                  class="block px-3 py-1.5 text-[12px] truncate hover-bg"
                  style="color: var(--text-primary);"
                >
                  {{ place.label }}
                </NuxtLink>
              </div>
            </template>
          </UPopover>
        </nav>
      </header>

      <main class="flex-1 min-h-0 overflow-y-auto custom-scrollbar" style="scrollbar-gutter: stable;">
        <SetupWizard
          v-if="initialized && !claudeDirExists"
          @complete="async () => { await loadConfig(); await Promise.all([fetchAgents(), fetchCommands(), fetchPlugins(), fetchSkills(), fetchWorkflows(), fetchServers(), fetchStyles()]) }"
        />
        <div v-show="initialized && claudeDirExists" class="h-full">
          <NuxtPage />
        </div>
        <div v-if="!initialized" class="flex items-center justify-center h-full">
          <UIcon name="i-lucide-loader-2" class="size-5 animate-spin" style="color: var(--text-disabled);" />
        </div>
      </main>
    </div>
    <GlobalSearch />
    <ShortcutHelp />
    <ChatPanel v-model:open="chatOpen" />
    <FileEditorSidebar v-if="!route.path.startsWith('/cli')" />
  </UApp>
</template>

<style scoped>
.accion-chrome {
  background: #14171e;
  color: #ece8df;
  border-bottom: 1px solid #2a2e38;
}
.no-drag {
  -webkit-app-region: no-drag;
  app-region: no-drag;
}
.chrome-search {
  display: flex;
  align-items: center;
  gap: 8px;
  width: min(440px, 42vw);
  height: 32px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid #343844;
  background: #1d212b;
  color: #9b978c;
  font-size: 12px;
}
.chrome-search kbd {
  font-family: var(--font-mono);
  font-size: 10px;
  color: #6f6b62;
}
.chrome-tool,
.chrome-icon,
.chrome-link {
  color: #b7b2a6;
  border-radius: 999px;
}
.chrome-tool,
.chrome-icon {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 10px;
}
.chrome-icon {
  width: 30px;
  justify-content: center;
  padding: 0;
}
.chrome-tool:hover,
.chrome-icon:hover,
.chrome-link:hover {
  background: #232833;
  color: #f4f1ea;
}
.chrome-tool-on {
  background: #232833;
  color: #f4f1ea;
}
.chrome-link {
  display: inline-flex;
  align-items: baseline;
  gap: 3px;
  padding: 4px 8px;
  font-size: 13px;
}
.chrome-active {
  color: #f4f1ea;
  box-shadow: inset 0 -2px 0 var(--accent);
  border-radius: 0;
}
.chrome-count {
  font-family: var(--font-mono);
  font-size: 9px;
  color: #8d887c;
}
.chrome-slash {
  color: #4a463f;
  padding: 0 4px;
  font-size: 12px;
}
</style>
