import { query } from '@anthropic-ai/claude-agent-sdk'
import { existsSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { getClaudeDir, resolveClaudePath } from '../utils/claudeDir'
import { MODEL_ALIAS_KEY } from '../utils/models'
import { DEFAULT_OUTPUT_STYLES } from '../utils/defaultOutputStyles'
import { parseFrontmatter } from '../utils/frontmatter'
import { resolveSkillInvocation } from '../utils/resolveSkill'
import { prepareClaudeProjectRuntime } from '../utils/claudeProjectRuntime'
import type { WorkflowProjectConfig } from '~/types'

interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

/** The Claude CLI accepts the short alias. The registry's full ids are rejected. */
function readModelAlias(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const aliases = Object.values(MODEL_ALIAS_KEY) as string[]
  return aliases.includes(value) ? value : undefined
}

function readMaxTurns(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  return Math.min(50, Math.max(1, Math.round(value)))
}

async function getOutputStyleContent(id: string, projectDir?: string): Promise<{ content: string; keepCodingInstructions: boolean } | null> {
  // 1. Check built-in
  const defaultStyle = DEFAULT_OUTPUT_STYLES.find(s => s.id === id)
  if (defaultStyle) {
    return {
      content: id === 'default' ? '' : defaultStyle.content,
      keepCodingInstructions: Boolean(defaultStyle.keepCodingInstructions),
    }
  }

  // 2. Check global files
  const globalPath = resolveClaudePath('output-styles', `${id}.md`)
  if (existsSync(globalPath)) {
    const raw = readFileSync(globalPath, 'utf-8')
    const { frontmatter, body } = parseFrontmatter<any>(raw)
    return {
      content: body,
      keepCodingInstructions: frontmatter['keep-coding-instructions'] === true || frontmatter.keepCodingInstructions === true,
    }
  }

  // 3. Check project files
  if (projectDir) {
    const projectPath = join(projectDir, '.claude', 'output-styles', `${id}.md`)
    if (existsSync(projectPath)) {
      const raw = readFileSync(projectPath, 'utf-8')
      const { frontmatter, body } = parseFrontmatter<any>(raw)
      return {
        content: body,
        keepCodingInstructions: frontmatter['keep-coding-instructions'] === true || frontmatter.keepCodingInstructions === true,
      }
    }
  }

  return null
}

function buildProjectContext(projectConfig: WorkflowProjectConfig | undefined, effectiveCwd: string, jiraIssueKey?: string): string {
  if (!projectConfig && !jiraIssueKey) return ''
  const lines: string[] = ['## Project & Delivery Context']
  if (projectConfig?.projectName) lines.push(`- **Project**: ${projectConfig.projectName}`)
  lines.push(`- **Working directory**: \`${effectiveCwd}\``)
  const extraFolders = (projectConfig?.projectFolders || []).filter(folder => folder && folder !== effectiveCwd)
  if (extraFolders.length) {
    lines.push('- **Project folders**:')
    for (const folder of extraFolders) lines.push(`  - \`${folder}\``)
  }
  if (projectConfig?.baseBranch) lines.push(`- **Base branch**: \`${projectConfig.baseBranch}\``)
  if (projectConfig?.testCommand) lines.push(`- **Test command**: \`${projectConfig.testCommand}\``)
  if (projectConfig?.lintCommand) lines.push(`- **Lint / Typecheck command**: \`${projectConfig.lintCommand}\``)

  const jira = projectConfig?.jira
  const issueKey = jiraIssueKey?.trim() || jira?.defaultIssueKey?.trim()
  if (jira?.enabled || issueKey) {
    lines.push('')
    lines.push('### Jira Integration')
    if (jira?.mcpServer) {
      lines.push(`- **Preferred Jira MCP server**: \`${jira.mcpServer}\` (use available Atlassian / Jira MCP tools first for reading/updating tickets).`)
    } else {
      lines.push('- **Jira MCP**: Use any available Atlassian / Jira MCP tools (`mcp__*atlassian*` / `mcp__*jira*`) first if connected.')
    }
    lines.push('- **Fallback**: If Jira MCP tools are unavailable in this session, fall back to the attached `npi-jira-skill` or local `jira` CLI.')
    if (jira?.projectKey) lines.push(`- **Jira Project Key**: \`${jira.projectKey}\``)
    if (issueKey) lines.push(`- **Target Jira Issue**: \`${issueKey}\``)
    if (jira?.confirmWrites !== false) {
      lines.push('- **Write Safety (MANDATORY)**: Read-only Jira lookups need no approval, but do NOT create, edit, comment on, attach files to, or transition Jira tickets unless the user has explicitly confirmed those exact writes in this turn. Otherwise, output the exact proposed Jira actions for human review.')
    }
  }

  return lines.join('\n')
}

async function loadSkillsSection(skillSlugs: string[]): Promise<string> {
  const unique = Array.from(new Set(skillSlugs.map(s => s.trim()).filter(Boolean)))
  if (!unique.length) return ''

  const sections: string[] = []
  for (const slug of unique) {
    try {
      const resolved = await resolveSkillInvocation(slug)
      if (!resolved?.body?.trim()) continue
      // Cap very large skills so we never blow up system prompt context
      const body = resolved.body.trim().slice(0, 12_000)
      sections.push(`### Skill: ${resolved.name}\n\n${body}`)
    } catch {
      // Skip unresolved skills gracefully
    }
  }

  if (!sections.length) return ''
  return `## Active Skills\nFollow these installed skill workflows where relevant to your step:\n\n${sections.join('\n\n---\n\n')}`
}

function defaultManagerPrompt(claudeDir: string): string {
  return `You are an assistant integrated into the Agent Manager UI. The user is managing their Claude Code agents, commands, skills, and plugins through a web interface.

The current working directory is the user's Claude configuration folder: ${claudeDir}

## File structure

- **Agents**: Markdown files in \`${claudeDir}/agents/\` with YAML frontmatter (name, description, model, color, memory)
- **Commands**: Markdown files in \`${claudeDir}/commands/\` (can be in subdirectories) with YAML frontmatter (name, description, argument-hint, allowed-tools)
- **Skills**: Each skill is a directory in \`${claudeDir}/skills/<name>/SKILL.md\` with YAML frontmatter (name, description, context, agent)
- **Settings**: \`${claudeDir}/settings.json\` — global Claude Code settings

## Capabilities

You can create, read, update, and delete any of these files. You can also:
- **Bulk operations**: Rename, update, or delete multiple agents/commands/skills at once. When doing bulk ops, list what you'll change and ask for confirmation before executing.
- **Audit**: Review all agents/commands/skills and report on quality, missing fields, inconsistencies.
- **Generate**: Create new agents/commands/skills from a plain-English description. Ask clarifying questions first.
- **Refactor**: Reorganize commands into directories, split large agents into agent+skills, consolidate duplicates.

## Rules

- Always confirm what you did after making changes.
- For destructive operations (delete, overwrite), list exactly what will be affected and ask for confirmation.
- When creating agents, use the YAML frontmatter format with --- delimiters.
- Keep the user informed of progress during multi-step operations.
- If the user describes what they need in plain English, translate that into the right agent/command/skill configuration.`
}

export default defineEventHandler(async (event) => {
  const body = await readBody<{
    messages: ChatMessage[]
    sessionId?: string
    agentSlug?: string
    projectDir?: string
    outputStyleId?: string
    model?: string
    maxTurns?: number
    skills?: string[]
    projectConfig?: WorkflowProjectConfig
    jiraIssueKey?: string
    workflowMode?: boolean
  }>(event)
  const modelAlias = readModelAlias(body.model)
  const maxTurns = readMaxTurns(body.maxTurns)

  if (!body.messages?.length) {
    throw createError({ statusCode: 400, message: 'messages is required' })
  }

  const lastUserMessage = body.messages.filter(m => m.role === 'user').pop()
  if (!lastUserMessage) {
    throw createError({ statusCode: 400, message: 'No user message found' })
  }

  const claudeDir = getClaudeDir()
  const requestedDir = body.projectDir || body.projectConfig?.projectDir
  const effectiveCwd = requestedDir && existsSync(requestedDir) ? requestedDir : claudeDir

  // Build system prompt depending on whether an agent is active
  let systemAppend: string
  const skillList: string[] = Array.isArray(body.skills) ? [...body.skills] : []

  if (body.agentSlug) {
    const agentPath = resolveClaudePath('agents', `${body.agentSlug}.md`)
    if (existsSync(agentPath)) {
      const raw = await readFile(agentPath, 'utf-8')
      const { frontmatter, body: agentBody } = parseFrontmatter<{ name?: string; skills?: string[] }>(raw)
      const agentName = frontmatter.name || body.agentSlug
      if (Array.isArray(frontmatter.skills)) {
        skillList.push(...frontmatter.skills)
      }
      systemAppend = `You are "${agentName}", a specialized agent. Follow these instructions precisely:\n\n${agentBody}\n\nThe current working directory is: ${effectiveCwd}`
    } else {
      systemAppend = defaultManagerPrompt(claudeDir)
    }
  } else {
    systemAppend = defaultManagerPrompt(claudeDir)
  }

  const projectContext = buildProjectContext(body.projectConfig, effectiveCwd, body.jiraIssueKey)
  if (projectContext) {
    systemAppend += `\n\n${projectContext}`
  }

  const projectRuntime = body.workflowMode
    ? await prepareClaudeProjectRuntime(body.projectConfig, effectiveCwd)
    : null
  if (projectRuntime) {
    systemAppend += `\n\n${projectRuntime.prompt}`
  }

  const skillsSection = await loadSkillsSection(skillList)
  if (skillsSection) {
    systemAppend += `\n\n${skillsSection}`
  }

  // Handle Output Style
  let systemPreset: 'claude_code' | 'none' = 'claude_code'
  if (body.outputStyleId) {
    const style = await getOutputStyleContent(body.outputStyleId, effectiveCwd)
    if (style) {
      if (style.content) {
        systemAppend += `\n\nAdditional style/behavioral instructions:\n${style.content}`
      }
      if (style.keepCodingInstructions === false) {
        systemPreset = 'none'
      }
    }
  }

  // Set up SSE headers
  setResponseHeaders(event, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
  })

  const sendEvent = (type: string, data: unknown) => {
    event.node.res.write(`data: ${JSON.stringify({ type, ...data as object })}\n\n`)
  }

  const allowedTools = body.workflowMode || body.agentSlug
    ? ['Read', 'Write', 'Edit', 'Glob', 'Grep', 'Bash', 'Skill', 'WebFetch', 'WebSearch', 'mcp__*']
    : ['Read', 'Write', 'Edit', 'Glob', 'Grep']

  try {
    let sessionId = body.sessionId || null
    let resultText = ''

    for await (const message of query({
      prompt: lastUserMessage.content,
      options: {
        cwd: effectiveCwd,
        ...(projectRuntime?.additionalDirectories.length
          ? { additionalDirectories: projectRuntime.additionalDirectories }
          : {}),
        allowedTools,
        permissionMode: 'bypassPermissions',
        allowDangerouslySkipPermissions: true,
        maxTurns: maxTurns ?? 10,
        settingSources: ['user', 'project', 'local'],
        ...(modelAlias ? { model: modelAlias } : {}),
        includePartialMessages: true,
        systemPrompt: systemPreset === 'none'
          ? systemAppend
          : {
              type: 'preset' as const,
              preset: 'claude_code' as const,
              append: systemAppend,
            },
        ...(sessionId ? { resume: sessionId } : {}),
      },
    })) {
      // Capture session ID for resumption
      if (message.type === 'system' && message.subtype === 'init') {
        sessionId = message.session_id
        sendEvent('session', { sessionId })
      }

      // Stream incremental text and thinking deltas
      if (message.type === 'stream_event' && message.event) {
        const evt = message.event as {
          type: string
          content_block?: { type: string }
          delta?: { type: string; text?: string; thinking?: string }
        }
        if (evt.type === 'content_block_start' && evt.content_block?.type === 'thinking') {
          sendEvent('thinking_start', {})
        }
        if (evt.type === 'content_block_delta') {
          if (evt.delta?.type === 'text_delta' && evt.delta.text) {
            sendEvent('text_delta', { text: evt.delta.text })
          } else if (evt.delta?.type === 'thinking_delta' && evt.delta.thinking) {
            sendEvent('thinking_delta', { text: evt.delta.thinking })
          }
        }
      }

      // Tool progress — surface what Claude is doing
      if (message.type === 'tool_progress') {
        const m = message as any
        sendEvent('tool_progress', {
          id: m.tool_use_id,
          toolName: m.tool_name,
          elapsed: m.elapsed_time_seconds,
        })
      }

      // Extract tool_use blocks from assistant messages
      const rawMsg = message as any
      if (rawMsg.type === 'assistant' && Array.isArray(rawMsg.message?.content)) {
        for (const block of rawMsg.message.content) {
          if (block?.type === 'tool_use') {
            sendEvent('tool_call', {
              id: block.id,
              toolName: block.name,
              input: block.input,
            })
          }
        }
      }

      // Extract tool_result blocks from user messages
      if (rawMsg.type === 'user' && Array.isArray(rawMsg.message?.content)) {
        for (const block of rawMsg.message.content) {
          if (block?.type === 'tool_result') {
            sendEvent('tool_result', {
              id: block.tool_use_id,
              toolName: block.name,
              result: block.content,
              isError: Boolean(block.is_error),
            })
          }
        }
      }

      // Direct tool_call / tool_result events (if emitted by SDK)
      if (rawMsg.type === 'tool_call') {
        sendEvent('tool_call', {
          id: rawMsg.id,
          toolName: rawMsg.tool_name,
          input: rawMsg.tool_input,
        })
      }

      if (rawMsg.type === 'tool_result') {
        sendEvent('tool_result', {
          id: rawMsg.tool_use_id,
          toolName: rawMsg.tool_name,
          result: rawMsg.content,
          isError: Boolean(rawMsg.is_error),
        })
      }

      // Final result
      if ('result' in message) {
        const m = message as any
        resultText = m.result
        sendEvent('result', { text: resultText, stopReason: m.stop_reason })
      }
    }

    sendEvent('done', { sessionId })
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : 'Unknown error'
    sendEvent('error', { message: errorMessage })
  }

  event.node.res.end()
})
