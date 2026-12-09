import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'

export default defineEventHandler(async (event) => {
  const slug = readParam(event, 'slug')
  const id = readParam(event, 'id')
  if (!slug || !id) throw createError({ statusCode: 400, message: 'slug and id are required' })

  const filePath = resolveClaudePath('agent-history', slug, `${id}.json`)
  if (!existsSync(filePath)) {
    throw createError({ statusCode: 404, message: `Session not found: ${id}` })
  }

  const raw = await readFile(filePath, 'utf-8')
  return JSON.parse(raw)
})
