import { query } from '@anthropic-ai/claude-agent-sdk'
import { homedir } from 'node:os'
import { DEFAULT_MODEL_ALIAS } from '../../utils/models'

const IMPROVE_TIMEOUT_MS = 110_000

interface ImproveRequest {
  name: string
  description: string
  currentInstructions: string
}

interface Suggestion {
  type: string
  description: string
  original: string
  suggested: string
}

interface ImproveResponse {
  suggestions: Suggestion[]
  improvedInstructions: string
}

export default defineEventHandler(async (event): Promise<ImproveResponse> => {
  const body = await readBody<ImproveRequest>(event)

  if (!body.name) {
    throw createError({ statusCode: 400, message: 'name is required' })
  }

  const isGeneration = !body.currentInstructions?.trim()

  const prompt = isGeneration
    ? `Generate instructions for an AI agent named "${body.name}" described as: "${body.description}". Write clear, specific instructions that tell the agent what to do, how to behave, and what constraints to follow. Return ONLY the instructions text, no JSON or metadata.`
    : `Review and improve these instructions for an AI agent named "${body.name}" (${body.description}):\n\n${body.currentInstructions}\n\nReturn a JSON object with this exact shape:\n{"suggestions": [{"type": "specificity|clarity|completeness|tone", "description": "what to improve", "original": "original text", "suggested": "improved text"}], "improvedInstructions": "full improved instructions"}\n\nReturn ONLY valid JSON, nothing else.`

  let resultText = ''
  let resultError = ''
  const abortController = new AbortController()
  const timer = setTimeout(() => abortController.abort(), IMPROVE_TIMEOUT_MS)

  try {
    for await (const message of query({
      prompt,
      options: {
        cwd: homedir(),
        maxTurns: 1,
        tools: [],
        permissionMode: 'dontAsk',
        persistSession: false,
        settingSources: [],
        thinking: { type: 'disabled' },
        effort: 'low',
        model: DEFAULT_MODEL_ALIAS,
        abortController,
        systemPrompt: {
          type: 'preset',
          preset: 'claude_code',
          append: 'You are helping improve agent instructions. Be concise and actionable. Do not use tools.',
        },
      },
    })) {
      if (message.type === 'result' && message.subtype === 'success') {
        resultText = message.result
      } else if (message.type === 'result') {
        resultError = message.errors?.filter(Boolean).join('; ') || 'Claude could not improve these instructions.'
      }
    }
  } catch (err: unknown) {
    if (abortController.signal.aborted) {
      throw createError({ statusCode: 504, message: 'Claude took too long to respond. Try again.' })
    }
    const msg = err instanceof Error ? err.message : 'Failed to call Claude'
    throw createError({ statusCode: 500, message: msg })
  } finally {
    clearTimeout(timer)
  }

  if (!resultText) {
    throw createError({ statusCode: 500, message: resultError || 'No response from Claude' })
  }

  // For generation mode, return raw text
  if (isGeneration) {
    return { suggestions: [], improvedInstructions: resultText.trim() }
  }

  // For improvement mode, try to parse JSON, including a fenced block.
  const fenced = resultText.trim().match(/```(?:json)?\s*([\s\S]*?)```/)
  const candidate = fenced?.[1]?.trim() || resultText.trim()
  try {
    const parsed = JSON.parse(candidate) as ImproveResponse
    if (parsed.improvedInstructions && Array.isArray(parsed.suggestions)) {
      return parsed
    }
  } catch {
    // Malformed JSON fallback: return raw text
  }

  return { suggestions: [], improvedInstructions: resultText.trim() }
})
