import { listAllWorkflowRuns } from '../../utils/workflowRuns'

export default defineEventHandler(async (event) => {
  const { limit } = getQuery(event) as { limit?: string }
  const parsed = limit ? Math.min(200, Math.max(1, Number(limit) || 50)) : 50
  return await listAllWorkflowRuns(parsed)
})
