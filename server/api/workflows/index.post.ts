import { writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { resolveClaudePath } from '../../utils/claudeDir'
import type { WorkflowPayload, Workflow, WorkflowInputMode, WorkflowProjectConfig, WorkflowReviewPolicy } from '~/types'

const INPUT_MODES: WorkflowInputMode[] = ['incoming', 'prompt', 'both', 'instructions']

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'workflow'
}

function sanitizeProjectConfig(value: unknown): WorkflowProjectConfig | undefined {
  if (!value || typeof value !== 'object') return undefined
  const raw = value as Record<string, unknown>
  const out: WorkflowProjectConfig = {}
  if (typeof raw.projectDir === 'string' && raw.projectDir.trim()) out.projectDir = raw.projectDir.trim()
  if (typeof raw.projectName === 'string' && raw.projectName.trim()) out.projectName = raw.projectName.trim()
  if (typeof raw.claudeProjectId === 'string' && raw.claudeProjectId.trim()) out.claudeProjectId = raw.claudeProjectId.trim()
  if (Array.isArray(raw.projectFolders)) {
    const folders = raw.projectFolders
      .filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
      .map(item => item.trim())
    if (folders.length) out.projectFolders = [...new Set(folders)]
  }
  if (typeof raw.baseBranch === 'string' && raw.baseBranch.trim()) out.baseBranch = raw.baseBranch.trim()
  if (typeof raw.testCommand === 'string' && raw.testCommand.trim()) out.testCommand = raw.testCommand.trim()
  if (typeof raw.lintCommand === 'string' && raw.lintCommand.trim()) out.lintCommand = raw.lintCommand.trim()
  if (raw.jira && typeof raw.jira === 'object') {
    const j = raw.jira as Record<string, unknown>
    out.jira = {
      enabled: Boolean(j.enabled),
      ...(typeof j.mcpServer === 'string' && j.mcpServer.trim() ? { mcpServer: j.mcpServer.trim() } : {}),
      ...(typeof j.projectKey === 'string' && j.projectKey.trim() ? { projectKey: j.projectKey.trim() } : {}),
      ...(typeof j.defaultIssueKey === 'string' && j.defaultIssueKey.trim() ? { defaultIssueKey: j.defaultIssueKey.trim() } : {}),
      confirmWrites: j.confirmWrites !== false,
    }
  }
  return Object.keys(out).length ? out : undefined
}

function sanitizeReviewPolicy(value: unknown): WorkflowReviewPolicy | undefined {
  if (!value || typeof value !== 'object') return undefined
  const raw = value as Record<string, unknown>
  const out: WorkflowReviewPolicy = {}
  if (raw.defaultMode === 'human' || raw.defaultMode === 'agent' || raw.defaultMode === 'both') {
    out.defaultMode = raw.defaultMode
  }
  if (typeof raw.maxReworkCycles === 'number' && Number.isFinite(raw.maxReworkCycles)) {
    out.maxReworkCycles = Math.min(5, Math.max(0, Math.round(raw.maxReworkCycles)))
  }
  if (typeof raw.strictGates === 'boolean') {
    out.strictGates = raw.strictGates
  }
  return Object.keys(out).length ? out : undefined
}

export default defineEventHandler(async (event) => {
  const body = await readBody<WorkflowPayload>(event)
  if (!body.name?.trim()) {
    throw createError({ statusCode: 400, message: 'name is required' })
  }

  const dir = resolveClaudePath('workflows')
  if (!existsSync(dir)) await mkdir(dir, { recursive: true })

  let slug = slugify(body.name)
  let filePath = join(dir, `${slug}.json`)
  let counter = 2
  while (existsSync(filePath)) {
    slug = `${slugify(body.name)}-${counter}`
    filePath = join(dir, `${slug}.json`)
    counter++
  }

  const projectConfig = sanitizeProjectConfig(body.projectConfig)
  const reviewPolicy = sanitizeReviewPolicy(body.reviewPolicy)

  const workflow: Omit<Workflow, 'slug' | 'filePath'> = {
    name: body.name.trim(),
    description: body.description || '',
    steps: body.steps || [],
    ...(body.edges !== undefined ? { edges: body.edges } : {}),
    ...(body.pauseBetweenSteps !== undefined ? { pauseBetweenSteps: body.pauseBetweenSteps !== false } : {}),
    ...(body.defaultInput && INPUT_MODES.includes(body.defaultInput) ? { defaultInput: body.defaultInput } : {}),
    ...(projectConfig ? { projectConfig } : {}),
    ...(reviewPolicy ? { reviewPolicy } : {}),
    createdAt: new Date().toISOString(),
  }

  await writeFile(filePath, JSON.stringify(workflow, null, 2), 'utf-8')
  return { slug, filePath, ...workflow } as Workflow
})
