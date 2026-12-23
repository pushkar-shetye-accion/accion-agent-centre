import { listClaudeDesktopProjects } from '../../utils/claudeDesktopProjects'

export default defineEventHandler(async () => {
  const projects = await listClaudeDesktopProjects()
  return { projects }
})
