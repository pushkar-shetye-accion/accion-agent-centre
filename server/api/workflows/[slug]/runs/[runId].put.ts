import { readWorkflowRun, saveWorkflowRun } from '../../../../utils/workflowRuns'
import type { WorkflowRun } from '~/types'

export default defineEventHandler(async (event) => {
  const slug = readParam(event, 'slug')
  const runId = readParam(event, 'runId')
  if (!slug || !runId) throw createError({ statusCode: 400, message: 'Missing slug or runId' })
  const body = await readBody<Partial<WorkflowRun>>(event) || {}
  const existing = await readWorkflowRun(slug, runId)

  const merged: WorkflowRun = {
    id: runId,
    workflowSlug: slug,
    workflowName: body.workflowName || existing?.workflowName || slug,
    status: body.status || existing?.status || 'running',
    initialPrompt: body.initialPrompt ?? existing?.initialPrompt ?? '',
    ...(body.projectDir ?? existing?.projectDir ? { projectDir: body.projectDir ?? existing?.projectDir } : {}),
    ...(body.jiraIssueKey ?? existing?.jiraIssueKey ? { jiraIssueKey: body.jiraIssueKey ?? existing?.jiraIssueKey } : {}),
    ...(body.automationOverride ?? existing?.automationOverride ? { automationOverride: body.automationOverride ?? existing?.automationOverride } : {}),
    startedAt: body.startedAt || existing?.startedAt || new Date().toISOString(),
    ...(body.completedAt ?? existing?.completedAt ? { completedAt: body.completedAt ?? existing?.completedAt } : {}),
    ...(typeof body.durationMs === 'number'
      ? { durationMs: body.durationMs }
      : typeof existing?.durationMs === 'number'
        ? { durationMs: existing.durationMs }
        : {}),
    ...(typeof body.notes === 'string'
      ? (body.notes.trim() ? { notes: body.notes.trim() } : {})
      : existing?.notes
        ? { notes: existing.notes }
        : {}),
    ...(body.pinned !== undefined
      ? (body.pinned ? { pinned: true } : {})
      : existing?.pinned
        ? { pinned: true }
        : {}),
    steps: Array.isArray(body.steps) ? body.steps : (existing?.steps || []),
  }

  return await saveWorkflowRun(merged)
})
