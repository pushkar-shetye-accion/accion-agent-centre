export const PRODUCT_NAME = 'Accion Agent Manager'
export const PRODUCT_SHORT = 'Accion'
export const PRODUCT_TAGLINE = 'A desk for agents, commands, skills, and workflows.'

export const ENTITY_ICONS = {
  agent: 'i-lucide-bot',
  command: 'i-lucide-square-terminal',
  skill: 'i-lucide-layers',
  plugin: 'i-lucide-blocks',
  workflow: 'i-lucide-waypoints',
  mcp: 'i-lucide-cable',
  style: 'i-lucide-a-large-small',
  artifact: 'i-lucide-archive',
  cli: 'i-lucide-square-code',
  explore: 'i-lucide-library',
  graph: 'i-lucide-share-2',
  settings: 'i-lucide-sliders-horizontal',
  dashboard: 'i-lucide-gauge',
} as const

export interface NavItem {
  label: string
  icon: string
  to: string
}

export interface NavSection {
  label: string
  items: NavItem[]
}

export const NAV_SECTIONS: NavSection[] = [
  {
    label: 'Library',
    items: [
      { label: 'Dashboard', icon: ENTITY_ICONS.dashboard, to: '/' },
      { label: 'Agents', icon: ENTITY_ICONS.agent, to: '/agents' },
      { label: 'Workflows', icon: ENTITY_ICONS.workflow, to: '/workflows' },
      { label: 'Run History', icon: 'i-lucide-history', to: '/workflows/history' },
      { label: 'Commands', icon: ENTITY_ICONS.command, to: '/commands' },
      { label: 'Skills', icon: ENTITY_ICONS.skill, to: '/skills' },
    ],
  },
  {
    label: 'Connect',
    items: [
      { label: 'Plugins', icon: ENTITY_ICONS.plugin, to: '/plugins' },
      { label: 'MCP Servers', icon: ENTITY_ICONS.mcp, to: '/mcp' },
      { label: 'Output Styles', icon: ENTITY_ICONS.style, to: '/output-styles' },
    ],
  },
  {
    label: 'Workspace',
    items: [
      { label: 'Artifacts', icon: ENTITY_ICONS.artifact, to: '/project-artifacts' },
      { label: 'CLI', icon: ENTITY_ICONS.cli, to: '/cli' },
      { label: 'Explore', icon: ENTITY_ICONS.explore, to: '/explore' },
      { label: 'Graph', icon: ENTITY_ICONS.graph, to: '/graph' },
      { label: 'Settings', icon: ENTITY_ICONS.settings, to: '/settings' },
    ],
  },
]

export const NAV_ITEMS: NavItem[] = NAV_SECTIONS.flatMap(section => section.items)
