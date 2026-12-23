import { readWorkflowRun } from '../../../../utils/workflowRuns'

export default defineEventHandler(async (event) => {
  const slug = readParam(event, 'slug')
  const runId = readParam(event, 'runId')
  if (!slug || !runId) throw createError({ statusCode: 400, message: 'Missing slug or runId' })
  const run = await readWorkflowRun(slug, runId)
  if (!run) throw createError({ statusCode: 404, message: 'Workflow run not found' })
  return run
})
