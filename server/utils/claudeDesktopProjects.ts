import { existsSync, statSync } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'

export interface ClaudeDesktopFolder {
  path: string
  name: string
  exists: boolean
}

export interface ClaudeDesktopLink {
  title: string
  url: string
}

export interface ClaudeDesktopProject {
  id: string
  name: string
  updatedAt?: string
  folders: ClaudeDesktopFolder[]
  links: ClaudeDesktopLink[]
  memoryFiles: string[]
  instructionsPreview?: string
  source: 'space' | 'project'
}

interface SpaceRecord {
  id: string
  name: string
  folders: string[]
  links: ClaudeDesktopLink[]
  instructions?: string
  updatedAt?: number
  projectUuid?: string
  accountId: string
  orgId: string
  dir: string
}

function claudeSupportDir(): string {
  if (process.platform === 'darwin') {
    return join(homedir(), 'Library', 'Application Support', 'Claude')
  }
  if (process.platform === 'win32') {
    return join(process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'Claude')
  }
  return join(homedir(), '.config', 'Claude')
}

function readable(buf: Buffer): string {
  let out = ''
  for (const byte of buf) {
    out += byte >= 32 && byte < 127 ? String.fromCharCode(byte) : '|'
  }
  return out
}

function normalizeFolderPath(path: string): string {
  return path.trim().replace(/\/+$/, '')
}

function folderEntry(path: string): ClaudeDesktopFolder {
  const normalized = normalizeFolderPath(path)
  return {
    path: normalized,
    name: basename(normalized) || normalized,
    exists: existsSync(normalized),
  }
}

function uniqueFolders(paths: string[]): ClaudeDesktopFolder[] {
  const seen = new Set<string>()
  const normalized: string[] = []
  for (const raw of paths) {
    const path = normalizeFolderPath(raw)
    if (!path || seen.has(path)) continue
    if (existsSync(path) && !isDirectory(path)) continue
    seen.add(path)
    normalized.push(path)
  }
  return normalized.map(folderEntry).sort((a, b) => a.name.localeCompare(b.name))
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

function preview(text: string | undefined): string | undefined {
  const value = text?.trim()
  if (!value) return undefined
  return value.length > 280 ? `${value.slice(0, 277)}...` : value
}

function isoFromMs(value: number | undefined): string | undefined {
  if (!value || !Number.isFinite(value)) return undefined
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString()
}

async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch {
    return null
  }
}

async function readActiveAccount(): Promise<{ accountId?: string; orgId?: string }> {
  const config = await readJson(join(claudeSupportDir(), 'config.json'))
  if (!config || typeof config !== 'object') return {}
  const record = config as Record<string, unknown>
  return {
    accountId: typeof record.lastKnownAccountUuid === 'string' ? record.lastKnownAccountUuid : undefined,
    orgId: typeof record.lastActiveOrgUuid === 'string' ? record.lastActiveOrgUuid : undefined,
  }
}

function readLinks(value: unknown): ClaudeDesktopLink[] {
  if (!Array.isArray(value)) return []
  const links: ClaudeDesktopLink[] = []
  for (const item of value) {
    if (typeof item === 'string' && item.trim()) {
      links.push({ title: item.trim(), url: item.trim() })
      continue
    }
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    const url = typeof record.url === 'string' ? record.url.trim() : ''
    if (!url) continue
    const title = typeof record.title === 'string' && record.title.trim()
      ? record.title.trim()
      : typeof record.name === 'string' && record.name.trim()
        ? record.name.trim()
        : url
    links.push({ title, url })
  }
  return links
}

function readFolderPaths(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const paths: string[] = []
  for (const item of value) {
    if (typeof item === 'string' && item.trim()) {
      paths.push(item.trim())
      continue
    }
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    const path = typeof record.path === 'string'
      ? record.path
      : typeof record.folder === 'string'
        ? record.folder
        : ''
    if (path.trim()) paths.push(path.trim())
  }
  return paths
}

async function listAccountDirs(): Promise<Array<{ accountId: string; orgId: string; dir: string }>> {
  const root = join(claudeSupportDir(), 'local-agent-mode-sessions')
  if (!existsSync(root)) return []
  const found: Array<{ accountId: string; orgId: string; dir: string }> = []
  for (const accountId of await readdir(root)) {
    const accountDir = join(root, accountId)
    try {
      if (!(await stat(accountDir)).isDirectory()) continue
    } catch {
      continue
    }
    for (const orgId of await readdir(accountDir)) {
      const dir = join(accountDir, orgId)
      try {
        if ((await stat(dir)).isDirectory()) found.push({ accountId, orgId, dir })
      } catch {
        // Skip unreadable account folders
      }
    }
  }
  return found
}

async function readSpaces(): Promise<SpaceRecord[]> {
  const spaces: SpaceRecord[] = []
  for (const account of await listAccountDirs()) {
    const data = await readJson(join(account.dir, 'spaces.json'))
    if (!data || typeof data !== 'object') continue
    const list = (data as { spaces?: unknown }).spaces
    if (!Array.isArray(list)) continue
    for (const item of list) {
      if (!item || typeof item !== 'object') continue
      const record = item as Record<string, unknown>
      const id = typeof record.id === 'string' ? record.id : ''
      const name = typeof record.name === 'string' ? record.name.trim() : ''
      if (!id || !name) continue
      const migration = record.migration && typeof record.migration === 'object'
        ? record.migration as Record<string, unknown>
        : null
      spaces.push({
        id,
        name,
        folders: readFolderPaths(record.folders),
        links: readLinks(record.links),
        instructions: typeof record.instructions === 'string' ? record.instructions : undefined,
        updatedAt: typeof record.updatedAt === 'number' ? record.updatedAt : undefined,
        projectUuid: typeof migration?.projectUuid === 'string' ? migration.projectUuid : undefined,
        accountId: account.accountId,
        orgId: account.orgId,
        dir: account.dir,
      })
    }
  }
  return spaces
}

async function readMemoryFiles(space: SpaceRecord): Promise<string[]> {
  const memoryDir = join(space.dir, 'spaces', space.id, 'memory')
  if (!existsSync(memoryDir)) return []
  try {
    const names = await readdir(memoryDir)
    return names.filter(name => name.endsWith('.md')).sort()
  } catch {
    return []
  }
}

async function readRemoteFolderSets(): Promise<string[][]> {
  const sets: string[][] = []
  for (const account of await listAccountDirs()) {
    const data = await readJson(join(account.dir, 'remote-session-spaces.json'))
    if (!data || typeof data !== 'object') continue
    const entries = (data as { entries?: unknown }).entries
    if (!Array.isArray(entries)) continue
    for (const entry of entries) {
      if (!entry || typeof entry !== 'object') continue
      const folders = readFolderPaths((entry as { folders?: unknown }).folders)
      if (folders.length) sets.push(folders)
    }
  }
  return sets
}

async function walkFiles(dir: string, acc: string[] = []): Promise<string[]> {
  if (!existsSync(dir)) return acc
  let names: string[] = []
  try {
    names = await readdir(dir)
  } catch {
    return acc
  }
  for (const name of names) {
    const path = join(dir, name)
    try {
      const info = await stat(path)
      if (info.isDirectory()) await walkFiles(path, acc)
      else if (info.isFile() && info.size < 8_000_000) acc.push(path)
    } catch {
      // Skip unreadable cache files
    }
  }
  return acc
}

function candidateParents(paths: string[]): string[] {
  const parents = new Set<string>()
  for (const path of paths) {
    if (!path.startsWith('/')) continue
    parents.add(dirname(path))
    const parts = path.split('/').filter(Boolean)
    if (parts.length >= 3) parents.add(`/${parts.slice(0, 3).join('/')}`)
  }
  return [...parents]
}

function resolveFolderToken(token: string, parents: string[]): string | null {
  const name = token.trim()
  if (!name || name.includes('/') || name.length > 80) return null
  for (const parent of parents) {
    const path = join(parent, name)
    if (existsSync(path)) return path
  }
  return null
}

function extractAttachedFolders(text: string, seedPaths: string[]): string[] {
  const folders = new Set<string>()
  let from = 0
  while (from < text.length) {
    const start = text.indexOf('attachedFolders', from)
    if (start < 0) break
    const raw = text.slice(start, start + 900)
    const end = raw.search(/sender"\||"\|content|contenta\|/)
    const block = end > 40 ? raw.slice(0, end) : raw
    const paths = block.match(/\/Users\/[A-Za-z0-9._+\/-]+/g) || []
    for (const path of paths) {
      if (existsSync(path)) folders.add(path)
    }
    const parents = candidateParents([...seedPaths, ...paths, ...folders])
    const tokens = block.match(/[A-Za-z0-9][A-Za-z0-9._-]{1,60}/g) || []
    for (const token of tokens) {
      const resolved = resolveFolderToken(token, parents)
      if (resolved) folders.add(resolved)
    }
    from = start + 'attachedFolders'.length
  }
  return [...folders]
}

interface RecoveredProject {
  id: string
  name: string
  folders: string[]
}

async function recoverCachedProjects(seedPaths: string[]): Promise<RecoveredProject[]> {
  const root = join(claudeSupportDir(), 'IndexedDB')
  const files = await walkFiles(root)
  const projects = new Map<string, RecoveredProject>()
  const folderSets: string[][] = []

  for (const file of files) {
    let buf: Buffer
    try {
      buf = await readFile(file)
    } catch {
      continue
    }
    const text = readable(buf)
    const attached = extractAttachedFolders(text, seedPaths)
    if (attached.length) folderSets.push(attached)

    const patterns = [
      /projecto"\|name"\|([^"|]{1,80})"\|uuid"\$?(01a[0-9a-f-]{20,36})/g,
      /"name"\s*:\s*"([^"]{1,80})"\s*,\s*"uuid"\s*:\s*"(01a[0-9a-f-]{20,36})"/g,
    ]
    for (const pattern of patterns) {
      for (const match of text.matchAll(pattern)) {
        const name = match[1]?.trim()
        const id = match[2]
        if (!name || !id) continue
        const existing = projects.get(id)
        projects.set(id, {
          id,
          name,
          folders: existing?.folders?.length ? existing.folders : attached,
        })
      }
    }
  }

  for (const project of projects.values()) {
    if (project.folders.length) continue
    const merged = new Set<string>()
    for (const set of folderSets) {
      for (const path of set) merged.add(path)
    }
    project.folders = [...merged]
  }

  return [...projects.values()]
}

function overlapCount(left: string[], right: string[]): number {
  const rightSet = new Set(right)
  return left.filter(path => rightSet.has(path)).length
}

function mergeRemoteFolders(projectFolders: string[], remoteSets: string[][]): string[] {
  const merged = new Set(projectFolders)
  for (const set of remoteSets) {
    if (overlapCount(projectFolders, set) >= 1 || (projectFolders.length === 0 && set.length > 1)) {
      for (const path of set) merged.add(path)
    }
  }
  return [...merged]
}

export async function listClaudeDesktopProjects(): Promise<ClaudeDesktopProject[]> {
  const active = await readActiveAccount()
  const spaces = await readSpaces()
  const remoteSets = await readRemoteFolderSets()
  const seedPaths = [
    ...spaces.flatMap(space => space.folders),
    ...remoteSets.flat(),
  ]
  const recovered = await recoverCachedProjects(seedPaths)
  const projects = new Map<string, ClaudeDesktopProject>()

  for (const space of spaces) {
    const id = space.projectUuid || space.id
    const recoveredMatch = recovered.find(item => item.id === space.projectUuid)
    const folders = uniqueFolders([
      ...space.folders,
      ...(recoveredMatch?.folders || []),
    ])
    const activeAccount = !active.accountId || space.accountId === active.accountId
    if (!activeAccount && !recoveredMatch) {
      // Keep other signed-in accounts available, after the active account is listed.
    }
    projects.set(id, {
      id,
      name: recoveredMatch?.name || space.name,
      updatedAt: isoFromMs(space.updatedAt),
      folders,
      links: space.links,
      memoryFiles: await readMemoryFiles(space),
      instructionsPreview: preview(space.instructions),
      source: recoveredMatch ? 'project' : 'space',
    })
  }

  for (const item of recovered) {
    const existing = projects.get(item.id)
    const folders = uniqueFolders(mergeRemoteFolders(
      [...(existing?.folders.map(folder => folder.path) || []), ...item.folders],
      remoteSets,
    ))
    projects.set(item.id, {
      id: item.id,
      name: item.name,
      updatedAt: existing?.updatedAt,
      folders,
      links: existing?.links || [],
      memoryFiles: existing?.memoryFiles || [],
      instructionsPreview: existing?.instructionsPreview,
      source: 'project',
    })
  }

  // A multi-folder remote session is a Claude project even when the catalog name
  // lives only in the desktop cache. Attach that folder set to the matching project.
  if (remoteSets.length) {
    const union = uniqueFolders(remoteSets.flat()).map(folder => folder.path)
    const named = [...projects.values()].find(project =>
      project.source === 'project' && overlapCount(project.folders.map(folder => folder.path), union) > 0,
    )
    if (named) {
      named.folders = uniqueFolders([...named.folders.map(folder => folder.path), ...union])
    }
  }

  const activeSpaceIds = new Set(
    spaces
      .filter(space => !active.accountId || space.accountId === active.accountId)
      .map(space => space.projectUuid || space.id),
  )

  return [...projects.values()].sort((a, b) => {
    if (b.folders.length !== a.folders.length) return b.folders.length - a.folders.length
    const aActive = activeSpaceIds.has(a.id) || a.source === 'project' ? 0 : 1
    const bActive = activeSpaceIds.has(b.id) || b.source === 'project' ? 0 : 1
    if (aActive !== bActive) return aActive - bActive
    return (b.updatedAt || '').localeCompare(a.updatedAt || '') || a.name.localeCompare(b.name)
  })
}
