import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { getClaudeDir } from './claudeDir'
import { listClaudeDesktopProjects } from './claudeDesktopProjects'
import type { WorkflowProjectConfig } from '~/types'

export interface ClaudeProjectRuntime {
  prompt: string
  additionalDirectories: string[]
  contextPath?: string
}

interface ChatIndexEntry {
  title: string
  folder: string
  path: string
  updatedAt: string
}

function safeId(value: string) {
  return value.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80) || 'project'
}

function historyKey(folder: string) {
  return folder.replace(/[^A-Za-z0-9]/g, '-')
}

function inside(folder: string, cwd: string) {
  const root = folder.replace(/\/+$/, '')
  return cwd === root || cwd.startsWith(`${root}/`)
}

async function readText(path: string, limit = 1200) {
  try {
    const text = (await readFile(path, 'utf8')).trim()
    if (!text) return ''
    return text.length > limit ? `${text.slice(0, limit - 3)}...` : text
  } catch {
    return ''
  }
}

async function listMarkdown(dir: string) {
  if (!existsSync(dir)) return []
  try {
    const names = await readdir(dir)
    return names.filter(name => name.endsWith('.md')).map(name => join(dir, name)).sort()
  } catch {
    return []
  }
}

function clipTitle(value: string) {
  const text = value.replace(/\s+/g, ' ').trim()
  return text.length > 140 ? `${text.slice(0, 137)}...` : text
}

async function sessionTitle(path: string) {
  try {
    const text = await readFile(path, 'utf8')
    const lines = text.split('\n').slice(0, 250)
    for (const line of lines) {
      if (!line.trim()) continue
      let entry: { type?: string; summary?: string; lastPrompt?: string; message?: { role?: string; content?: unknown } }
      try {
        entry = JSON.parse(line)
      } catch {
        continue
      }
      if (entry.summary) return clipTitle(entry.summary)
      if (entry.type === 'last-prompt' && entry.lastPrompt) return clipTitle(entry.lastPrompt)
      const content = entry.message?.content
      if (entry.type === 'user' && typeof content === 'string' && content.trim()) return clipTitle(content)
    }
  } catch {
    // Fall back to the session id
  }
  return basename(path, '.jsonl')
}

async function recentSessions(historyDir: string, folder: string, limit: number): Promise<ChatIndexEntry[]> {
  if (!existsSync(historyDir)) return []
  let names: string[] = []
  try {
    names = (await readdir(historyDir)).filter(name => name.endsWith('.jsonl') && !name.startsWith('agent-'))
  } catch {
    return []
  }
  const ranked = await Promise.all(names.map(async (name) => {
    const path = join(historyDir, name)
    try {
      return { path, mtime: (await stat(path)).mtimeMs }
    } catch {
      return null
    }
  }))
  const newest = ranked.filter((item): item is { path: string; mtime: number } => Boolean(item))
    .sort((a, b) => b.mtime - a.mtime)
    .slice(0, limit)

  const sessions: ChatIndexEntry[] = []
  for (const item of newest) {
    sessions.push({
      title: await sessionTitle(item.path),
      folder,
      path: item.path,
      updatedAt: new Date(item.mtime).toISOString(),
    })
  }
  return sessions
}

async function desktopSessions(folders: string[], limit: number): Promise<ChatIndexEntry[]> {
  const root = join(homedir(), 'Library', 'Application Support', 'Claude', 'claude-code-sessions')
  if (!existsSync(root)) return []
  const found: Array<ChatIndexEntry & { mtime: number }> = []

  async function walk(dir: string, depth: number) {
    if (depth > 3 || found.length > 200) return
    let names: string[] = []
    try {
      names = await readdir(dir)
    } catch {
      return
    }
    for (const name of names) {
      const path = join(dir, name)
      let info
      try {
        info = await stat(path)
      } catch {
        continue
      }
      if (info.isDirectory()) {
        await walk(path, depth + 1)
        continue
      }
      if (!name.endsWith('.json')) continue
      try {
        const record = JSON.parse(await readFile(path, 'utf8')) as { cwd?: string; title?: string; lastActivityAt?: number; cliSessionId?: string }
        if (!record || typeof record !== 'object' || Array.isArray(record)) continue
        const cwd = record.cwd || ''
        const folder = folders.find(item => inside(item, cwd))
        if (!folder) continue
        found.push({
          title: record.title || record.cliSessionId || name,
          folder,
          path,
          updatedAt: new Date(record.lastActivityAt || info.mtimeMs).toISOString(),
          mtime: record.lastActivityAt || info.mtimeMs,
        })
      } catch {
        // Skip unreadable session records
      }
    }
  }

  await walk(root, 0)
  return found.sort((a, b) => b.mtime - a.mtime).slice(0, limit).map(({ mtime: _mtime, ...entry }) => entry)
}

async function localArtifacts(folder: string) {
  const files: string[] = []
  for (const name of ['CLAUDE.md', 'AGENTS.md']) {
    const path = join(folder, name)
    if (existsSync(path)) files.push(path)
  }
  const agentsDir = join(folder, '.claude', 'agents')
  if (existsSync(agentsDir)) {
    try {
      for (const name of await readdir(agentsDir)) {
        if (name.endsWith('.md')) files.push(join(agentsDir, name))
      }
    } catch {
      // Skip unreadable agent folders
    }
  }
  return files.slice(0, 12)
}

async function spaceMemoryFiles(projectId: string) {
  const root = join(homedir(), 'Library', 'Application Support', 'Claude', 'local-agent-mode-sessions')
  if (!existsSync(root)) return { instructions: '', files: [] as string[], dirs: [] as string[] }
  const files: string[] = []
  const dirs: string[] = []
  let instructions = ''

  async function walk(dir: string, depth: number) {
    if (depth > 3) return
    let names: string[] = []
    try {
      names = await readdir(dir)
    } catch {
      return
    }
    if (names.includes('spaces.json')) {
      try {
        const data = JSON.parse(await readFile(join(dir, 'spaces.json'), 'utf8')) as { spaces?: Array<Record<string, unknown>> }
        for (const space of data.spaces || []) {
          const migration = space.migration && typeof space.migration === 'object' ? space.migration as { projectUuid?: string } : null
          const id = typeof space.id === 'string' ? space.id : ''
          if (id !== projectId && migration?.projectUuid !== projectId) continue
          if (typeof space.instructions === 'string') instructions = space.instructions.trim()
          const memoryDir = join(dir, 'spaces', id, 'memory')
          const memory = await listMarkdown(memoryDir)
          if (memory.length) {
            dirs.push(memoryDir)
            files.push(...memory)
          }
        }
      } catch {
        // Skip unreadable space catalogs
      }
    }
    for (const name of names) {
      const path = join(dir, name)
      try {
        if ((await stat(path)).isDirectory()) await walk(path, depth + 1)
      } catch {
        // Skip unreadable entries
      }
    }
  }

  await walk(root, 0)
  return { instructions, files, dirs }
}

export async function prepareClaudeProjectRuntime(
  projectConfig: WorkflowProjectConfig | undefined,
  cwd: string,
): Promise<ClaudeProjectRuntime | null> {
  const projectId = projectConfig?.claudeProjectId?.trim()
  const configuredFolders = (projectConfig?.projectFolders || []).filter(folder => folder && existsSync(folder))
  if (!projectId && !configuredFolders.length) return null

  const projects = projectId ? await listClaudeDesktopProjects() : []
  const project = projectId ? projects.find(item => item.id === projectId) : undefined
  const folders = [...new Set([
    ...(project?.folders.filter(folder => folder.exists).map(folder => folder.path) || []),
    ...configuredFolders,
  ])]

  const historyRoot = join(homedir(), '.claude', 'projects')
  const memoryFiles: string[] = []
  const accessDirs = new Set<string>()
  const chats: ChatIndexEntry[] = []
  const artifacts: string[] = []

  for (const folder of folders) {
    if (folder !== cwd) accessDirs.add(folder)
    const historyDir = join(historyRoot, historyKey(folder))
    if (existsSync(historyDir)) {
      accessDirs.add(historyDir)
      memoryFiles.push(...await listMarkdown(join(historyDir, 'memory')))
      chats.push(...await recentSessions(historyDir, folder, 3))
    }
    artifacts.push(...await localArtifacts(folder))
  }

  const space = projectId ? await spaceMemoryFiles(projectId) : { instructions: '', files: [] as string[], dirs: [] as string[] }
  memoryFiles.push(...space.files)
  for (const dir of space.dirs) accessDirs.add(dir)

  const desktopChats = await desktopSessions(folders, 12)
  const contextDir = join(getClaudeDir(), 'workflow-project-context', safeId(projectId || projectConfig?.projectName || 'project'))
  await mkdir(contextDir, { recursive: true })
  const contextPath = join(contextDir, 'CONTEXT.md')

  const lines = [
    `# ${project?.name || projectConfig?.projectName || 'Claude project'}`,
    '',
    'This workflow is running inside this Claude project. Read the files listed here when the task needs project context.',
    '',
    `Working directory: ${cwd}`,
    '',
    '## Folders',
    ...folders.map(folder => `- ${folder}`),
  ]

  const instructions = space.instructions || project?.instructionsPreview || ''
  if (instructions) {
    lines.push('', '## Instructions', '', instructions)
  }
  if (project?.links.length) {
    lines.push('', '## Links', ...project.links.map(link => `- ${link.title}: ${link.url}`))
  }

  lines.push('', '## Memory')
  if (!memoryFiles.length) lines.push('- No memory files found for this project.')
  for (const file of memoryFiles.slice(0, 12)) {
    const excerpt = await readText(file, 500)
    lines.push(`- ${file}`)
    if (excerpt) lines.push('', excerpt, '')
  }

  lines.push('', '## Recent chats')
  const chatLines = [...desktopChats, ...chats]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 24)
  if (!chatLines.length) lines.push('- No local chats found for these folders.')
  for (const chat of chatLines) {
    lines.push(`- ${chat.updatedAt} · ${chat.title} · ${chat.folder}`)
    lines.push(`  ${chat.path}`)
  }

  lines.push('', '## Project files and artifacts')
  if (!artifacts.length) lines.push('- No CLAUDE.md, AGENTS.md, or local agents found in the project folders.')
  for (const file of artifacts.slice(0, 40)) lines.push(`- ${file}`)

  await writeFile(contextPath, `${lines.join('\n')}\n`, 'utf8')
  accessDirs.add(contextDir)

  const prompt = [
    '## Claude Project Runtime',
    `You are running as part of the Claude project **${project?.name || projectConfig?.projectName || projectId}**.`,
    `Read \`${contextPath}\` first when the task depends on project folders, memory, earlier chats, instructions, or local project files.`,
    'You can read every folder and chat transcript listed in that file. Keep writes in the working directory unless the task requires another project folder.',
  ].join('\n')

  return {
    prompt,
    additionalDirectories: [...accessDirs].filter(dir => dir !== cwd && existsSync(dir)),
    contextPath,
  }
}
