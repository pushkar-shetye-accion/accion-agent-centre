import { randomUUID } from 'node:crypto'
import { saveWorkflowRun } from '../../../../utils/workflowRuns'
import type { WorkflowRun } from '~/types'

export default defineEventHandler(async (event) => {
  const slug = readParam(event, 'slug')
  if (!slug) throw createError({ statusCode: 400, message: 'Missing workflow slug' })
  const body = await readBody<Partial<WorkflowRun>>(event)
  if (!body?.initialPrompt) {
    throw createError({ statusCode: 400, message: 'initialPrompt is required' })
  }

  const now = new Date()
  const stamp = now.toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const id = body.id || `${stamp}-${randomUUID().slice(0, 6)}`

  const run: WorkflowRun = {
    id,
    workflowSlug: slug,
    workflowName: body.workflowName || slug,
    status: body.status || 'running',
    initialPrompt: body.initialPrompt,
    ...(body.projectDir ? { projectDir: body.projectDir } : {}),
    ...(body.jiraIssueKey ? { jiraIssueKey: body.jiraIssueKey } : {}),
    ...(body.automationOverride ? { automationOverride: body.automationOverride } : {}),
    startedAt: body.startedAt || now.toISOString(),
    ...(body.completedAt ? { completedAt: body.completedAt } : {}),
    ...(typeof body.durationMs === 'number' ? { durationMs: body.durationMs } : {}),
    ...(typeof body.notes === 'string' && body.notes.trim() ? { notes: body.notes.trim() } : {}),
    ...(body.pinned ? { pinned: true } : {}),
    steps: Array.isArray(body.steps) ? body.steps : [],
  }

  return await saveWorkflowRun(run)
})
