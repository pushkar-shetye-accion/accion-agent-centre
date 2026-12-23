import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { resolveClaudePath } from './claudeDir'
import type { WorkflowRun, WorkflowRunSummary } from '~/types'

const SAFE_ID_RE = /^[a-zA-Z0-9._-]+$/

export function validateRunSegment(value: string, label: string): string {
  const trimmed = value.trim()
  if (!trimmed || !SAFE_ID_RE.test(trimmed) || trimmed.includes('..')) {
    throw createError({ statusCode: 400, message: `Invalid ${label}` })
  }
  return trimmed
}

export function getWorkflowRunsDir(slug: string): string {
  return resolveClaudePath('workflow-runs', validateRunSegment(slug, 'workflow slug'))
}

export function getWorkflowRunPath(slug: string, runId: string): string {
  return join(getWorkflowRunsDir(slug), `${validateRunSegment(runId, 'run id')}.json`)
}

export function summarizeWorkflowRun(run: WorkflowRun): WorkflowRunSummary {
  const stepCounts = {
    total: run.steps.length,
    completed: 0,
    failed: 0,
    skipped: 0,
    running: 0,
    pending: 0,
  }
  let approved = 0
  let changesRequested = 0
  let totalToolCalls = 0
  let totalReworks = 0

  for (const step of run.steps) {
    if (step.status in stepCounts) {
      stepCounts[step.status as keyof typeof stepCounts]++
    }
    if (step.review?.verdict === 'approved') approved++
    if (step.review?.verdict === 'changes_requested') changesRequested++
    totalToolCalls += step.toolCalls?.length || 0
    totalReworks += step.reworkCount || 0
  }

  return {
    id: run.id,
    workflowSlug: run.workflowSlug,
    workflowName: run.workflowName,
    status: run.status,
    initialPrompt: run.initialPrompt,
    ...(run.projectDir ? { projectDir: run.projectDir } : {}),
    ...(run.jiraIssueKey ? { jiraIssueKey: run.jiraIssueKey } : {}),
    startedAt: run.startedAt,
    ...(run.completedAt ? { completedAt: run.completedAt } : {}),
    ...(typeof run.durationMs === 'number' ? { durationMs: run.durationMs } : {}),
    ...(run.notes ? { notes: run.notes } : {}),
    ...(run.pinned ? { pinned: true } : {}),
    attention: run.status === 'paused' || run.status === 'failed' || run.status === 'running',
    stepCounts,
    reviewSummary: { approved, changesRequested },
    totalToolCalls,
    totalReworks,
  }
}

export async function saveWorkflowRun(run: WorkflowRun): Promise<WorkflowRun> {
  const dir = getWorkflowRunsDir(run.workflowSlug)
  if (!existsSync(dir)) await mkdir(dir, { recursive: true })
  const filePath = getWorkflowRunPath(run.workflowSlug, run.id)
  await writeFile(filePath, JSON.stringify(run, null, 2), 'utf-8')
  return run
}

export async function readWorkflowRun(slug: string, runId: string): Promise<WorkflowRun | null> {
  const filePath = getWorkflowRunPath(slug, runId)
  if (!existsSync(filePath)) return null
  const raw = await readFile(filePath, 'utf-8')
  return JSON.parse(raw) as WorkflowRun
}

export async function listWorkflowRunsForSlug(slug: string, limit = 100): Promise<WorkflowRunSummary[]> {
  const dir = getWorkflowRunsDir(slug)
  if (!existsSync(dir)) return []
  const files = (await readdir(dir)).filter(f => f.endsWith('.json'))
  const summaries: WorkflowRunSummary[] = []
  for (const file of files) {
    try {
      const raw = await readFile(join(dir, file), 'utf-8')
      const run = JSON.parse(raw) as WorkflowRun
      summaries.push(summarizeWorkflowRun(run))
    } catch {
      // Skip malformed files
    }
  }
  return summaries
    .sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1
      return new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()
    })
    .slice(0, limit)
}

export async function listAllWorkflowRuns(limit = 50): Promise<WorkflowRunSummary[]> {
  const root = resolveClaudePath('workflow-runs')
  if (!existsSync(root)) return []
  const entries = await readdir(root, { withFileTypes: true })
  const all: WorkflowRunSummary[] = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    try {
      const list = await listWorkflowRunsForSlug(entry.name, limit)
      all.push(...list)
    } catch {
      // Skip invalid directories
    }
  }
  return all
    .sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1
      return new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()
    })
    .slice(0, limit)
}

export async function deleteWorkflowRun(slug: string, runId: string): Promise<boolean> {
  const filePath = getWorkflowRunPath(slug, runId)
  if (!existsSync(filePath)) return false
  await unlink(filePath)
  return true
}
