import { readFile, writeFile, unlink } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { resolveClaudePath } from '../../utils/claudeDir'
import type { Workflow, WorkflowEdge, WorkflowInputMode } from '~/types'

const INPUT_MODES: WorkflowInputMode[] = ['incoming', 'prompt', 'both', 'instructions']

function readInputMode(value: unknown): WorkflowInputMode | undefined {
  return typeof value === 'string' && INPUT_MODES.includes(value as WorkflowInputMode)
    ? value as WorkflowInputMode
    : undefined
}

function readEdges(value: unknown): WorkflowEdge[] | undefined {
  if (!Array.isArray(value)) return undefined
  const edges: WorkflowEdge[] = []
  for (const edge of value) {
    if (!edge || typeof edge !== 'object') continue
    const record = edge as Record<string, unknown>
    const id = record.id
    const source = record.source
    const target = record.target
    if (typeof id !== 'string' || typeof source !== 'string' || typeof target !== 'string') continue
    if (!id || !source || !target || source === target) continue
    edges.push({ id, source, target })
  }
  return edges
}

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'workflow'
}

export default defineEventHandler(async (event) => {
  const slug = readParam(event, 'slug')
  if (!slug) throw createError({ statusCode: 400, message: 'Missing workflow' })
  const filePath = resolveClaudePath('workflows', `${slug}.json`)

  if (!existsSync(filePath)) {
    throw createError({ statusCode: 404, message: 'Workflow not found' })
  }

  const body = await readBody(event) || {}
  const existing = JSON.parse(await readFile(filePath, 'utf-8'))
  const nextName = typeof body.name === 'string' ? body.name.trim() : existing.name
  if (body.name !== undefined && !nextName) {
    throw createError({ statusCode: 400, message: 'Name is required' })
  }

  const updated: Record<string, unknown> = {
    ...existing,
    ...(body.name !== undefined ? { name: nextName } : {}),
    ...(body.description !== undefined ? { description: body.description } : {}),
    ...(body.steps !== undefined ? { steps: body.steps } : {}),
    ...(body.edges !== undefined ? { edges: readEdges(body.edges) ?? [] } : {}),
    ...(body.pauseBetweenSteps !== undefined ? { pauseBetweenSteps: body.pauseBetweenSteps !== false } : {}),
    ...(body.defaultInput !== undefined ? { defaultInput: readInputMode(body.defaultInput) ?? 'incoming' } : {}),
    ...(body.lastRunAt !== undefined ? { lastRunAt: body.lastRunAt } : {}),
  }
  delete updated.workingDir

  let finalSlug = slug
  let finalPath = filePath
  const previousSlug = slugify(String(existing.name || slug))
  const nextSlug = slugify(String(updated.name || existing.name || slug))
  // Only move the file when the name itself slugifies differently.
  // A saved "name-2" file stays put when the display name is unchanged.
  if (nextSlug !== previousSlug && nextSlug !== slug) {
    finalSlug = nextSlug
    finalPath = resolveClaudePath('workflows', `${finalSlug}.json`)
    if (existsSync(finalPath)) {
      throw createError({ statusCode: 409, message: `A workflow named "${updated.name}" already exists.` })
    }
  }

  await writeFile(finalPath, JSON.stringify(updated, null, 2), 'utf-8')
  if (finalPath !== filePath) await unlink(filePath)

  return { slug: finalSlug, filePath: finalPath, ...updated } as Workflow
})
