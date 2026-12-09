import { listSessions } from '../../../utils/claudeProjects'

export default defineEventHandler(async (event) => {
  const projectName = readParam(event, 'project')

  if (!projectName) {
    throw createError({
      statusCode: 400,
      message: 'Project name is required',
    })
  }

  const sessions = await listSessions(projectName)
  return sessions
})
