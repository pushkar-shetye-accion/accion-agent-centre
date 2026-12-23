import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { resolveClaudePath } from '../../utils/claudeDir'
import type { JiraMcpServerInfo, JiraMcpStatus } from '~/types'

const execFileAsync = promisify(execFile)

const JIRA_PATTERN = /(jira|atlassian)/i
const CLI_CACHE_TTL_MS = 5 * 60_000

let cliProbeCache: { timestamp: number; servers: JiraMcpServerInfo[] } | null = null

async function probeClaudeMcpList(forceRefresh: boolean): Promise<JiraMcpServerInfo[]> {
  if (!forceRefresh && cliProbeCache && Date.now() - cliProbeCache.timestamp < CLI_CACHE_TTL_MS) {
    return cliProbeCache.servers
  }

  const found: JiraMcpServerInfo[] = []
  try {
    const extraPath = ['/opt/homebrew/bin', '/usr/local/bin', join(homedir(), '.local/bin')].join(':')
    const { stdout } = await execFileAsync('claude', ['mcp', 'list'], {
      timeout: 30_000,
      env: { ...process.env, PATH: `${extraPath}:${process.env.PATH || ''}` },
    })

    for (const rawLine of stdout.split('\n')) {
      const line = rawLine.trim()
      if (!line || !JIRA_PATTERN.test(line)) continue
      // Format: "<name>: <url or command> - <status>"
      const colonIdx = line.indexOf(': ')
      if (colonIdx < 1) continue
      const name = line.slice(0, colonIdx).trim()
      const rest = line.slice(colonIdx + 2).trim()
      const dashIdx = rest.lastIndexOf(' - ')
      const target = dashIdx >= 0 ? rest.slice(0, dashIdx).trim() : rest
      const statusText = dashIdx >= 0 ? rest.slice(dashIdx + 3).trim().toLowerCase() : ''

      let status: JiraMcpServerInfo['status'] = 'configured'
      if (statusText.includes('connected') || statusText.includes('✔')) status = 'connected'
      else if (statusText.includes('needs authentication') || statusText.includes('auth')) status = 'needs-auth'
      else if (statusText.includes('failed') || statusText.includes('error') || statusText.includes('✘')) status = 'error'

      const source: JiraMcpServerInfo['source'] = name.startsWith('plugin:')
        ? 'plugin'
        : name.startsWith('claude.ai ')
          ? 'claude-remote'
          : 'global'

      const urlMatch = target.match(/https?:\/\/\S+/)
      found.push({
        name,
        source,
        ...(urlMatch ? { url: urlMatch[0] } : {}),
        status,
      })
    }
  } catch {
    // Fallback to auth cache if `claude mcp list` is unavailable or times out
    const cachePath = resolveClaudePath('mcp-needs-auth-cache.json')
    if (existsSync(cachePath)) {
      try {
        const raw = await readFile(cachePath, 'utf-8')
        const data = JSON.parse(raw) as Record<string, unknown>
        for (const name of Object.keys(data)) {
          if (!JIRA_PATTERN.test(name)) continue
          found.push({
            name,
            source: name.startsWith('plugin:') ? 'plugin' : 'claude-remote',
            status: 'needs-auth',
          })
        }
      } catch {
        // Ignore malformed cache
      }
    }
  }

  cliProbeCache = { timestamp: Date.now(), servers: found }
  return found
}

async function readLocalMcpServers(filePath: string, source: 'global' | 'project'): Promise<JiraMcpServerInfo[]> {
  if (!existsSync(filePath)) return []
  try {
    const raw = await readFile(filePath, 'utf-8')
    const data = JSON.parse(raw) as { mcpServers?: Record<string, { url?: string; disabled?: boolean }> }
    if (!data.mcpServers) return []
    const out: JiraMcpServerInfo[] = []
    for (const [name, cfg] of Object.entries(data.mcpServers)) {
      if (cfg?.disabled) continue
      if (!JIRA_PATTERN.test(name) && !(cfg?.url && JIRA_PATTERN.test(cfg.url))) continue
      out.push({
        name,
        source,
        ...(cfg?.url ? { url: cfg.url } : {}),
        status: 'configured',
      })
    }
    return out
  } catch {
    return []
  }
}

export default defineEventHandler(async (event): Promise<JiraMcpStatus> => {
  const query = getQuery(event) as { workingDir?: string; refresh?: string }
  const forceRefresh = query.refresh === '1' || query.refresh === 'true'

  const [globalServers, projectServers, cliServers] = await Promise.all([
    readLocalMcpServers(join(homedir(), '.claude.json'), 'global'),
    query.workingDir ? readLocalMcpServers(join(query.workingDir, '.mcp.json'), 'project') : Promise.resolve([]),
    probeClaudeMcpList(forceRefresh),
  ])

  const merged = new Map<string, JiraMcpServerInfo>()
  for (const s of [...cliServers, ...globalServers, ...projectServers]) {
    const existing = merged.get(s.name)
    if (!existing || (existing.status !== 'connected' && s.status === 'connected')) {
      merged.set(s.name, s)
    }
  }

  const servers = Array.from(merged.values()).sort((a, b) => {
    const score = (s: JiraMcpServerInfo) => (s.status === 'connected' ? 0 : s.status === 'configured' ? 1 : 2)
    return score(a) - score(b) || a.name.localeCompare(b.name)
  })

  const preferred = servers.find(s => s.status === 'connected') || servers.find(s => s.status === 'configured') || null
  const hasNpiJiraSkill = existsSync(resolveClaudePath('skills', 'npi-jira-skill', 'SKILL.md'))
  const hasJiraCliConfig = existsSync(join(homedir(), '.config', '.jira', '.config.yml'))

  return {
    available: servers.some(s => s.status === 'connected' || s.status === 'configured'),
    preferredMcpServer: preferred?.name ?? null,
    servers,
    hasNpiJiraSkill,
    hasJiraCliConfig,
  }
})
