import { listWorkflowRunsForSlug } from '../../../../utils/workflowRuns'

export default defineEventHandler(async (event) => {
  const slug = readParam(event, 'slug')
  if (!slug) throw createError({ statusCode: 400, message: 'Missing workflow slug' })
  return await listWorkflowRunsForSlug(slug)
})
