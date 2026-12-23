import type { Agent, Workflow, WorkflowPreflightIssue, WorkflowRun, WorkflowRunStep, WorkflowRunSummary } from '~/types'
import { hasCycle, resolvedLinks } from '~/utils/workflowGraph'

export function runNeedsAttention(run: Pick<WorkflowRunSummary, 'status' | 'attention'>): boolean {
  return Boolean(run.attention) || run.status === 'paused' || run.status === 'failed' || run.status === 'running'
}

export function validateWorkflow(workflow: Pick<Workflow, 'steps' | 'edges'>, agents: Agent[] = []): WorkflowPreflightIssue[] {
  const issues: WorkflowPreflightIssue[] = []
  const steps = workflow.steps || []
  const agentSlugs = new Set(agents.map(agent => agent.slug))
  const stepIds = new Set(steps.map(step => step.id))
  const enabled = steps.filter(step => step.enabled !== false)

  if (!steps.length) {
    issues.push({ severity: 'error', message: 'Add at least one agent step before running.' })
  }
  if (steps.length && !enabled.length) {
    issues.push({ severity: 'error', message: 'Every step is disabled. Enable at least one step to run.' })
  }

  for (const step of enabled) {
    if (!step.agentSlug) {
      issues.push({ severity: 'error', message: `${step.label || 'A step'} has no agent assigned.`, stepId: step.id })
    } else if (agents.length && !agentSlugs.has(step.agentSlug)) {
      issues.push({ severity: 'error', message: `${step.label} points at missing agent “${step.agentSlug}”.`, stepId: step.id })
    }
    if (!step.label?.trim()) {
      issues.push({ severity: 'warning', message: `Step ${step.id} has no label.`, stepId: step.id })
    }
    if (step.review?.enabled) {
      if (!(step.review.criteria || []).some(item => item.trim())) {
        issues.push({ severity: 'warning', message: `${step.label} is a review gate with no checklist items.`, stepId: step.id })
      }
      if (step.review.reworkTargetStepId && !stepIds.has(step.review.reworkTargetStepId)) {
        issues.push({ severity: 'error', message: `${step.label} reworks to a step that no longer exists.`, stepId: step.id })
      }
    }
    for (const skill of step.skills || []) {
      if (!skill.trim()) {
        issues.push({ severity: 'warning', message: `${step.label} has an empty skill reference.`, stepId: step.id })
      }
    }
  }

  const edges = workflow.edges || []
  if (hasCycle(steps, resolvedLinks(steps, edges))) {
    issues.push({ severity: 'error', message: 'The graph has a cycle, so some steps can never start.' })
  }
  if (steps.length > 1 && edges.length) {
    const linked = new Set<string>()
    for (const edge of edges) {
      linked.add(edge.source)
      linked.add(edge.target)
      if (!stepIds.has(edge.source) || !stepIds.has(edge.target)) {
        issues.push({ severity: 'error', message: 'A graph edge points at a missing step.' })
      }
    }
    for (const step of enabled) {
      if (!linked.has(step.id) && enabled.length > 1) {
        issues.push({ severity: 'warning', message: `${step.label} is not connected to the rest of the graph.`, stepId: step.id })
      }
    }
  }

  return issues
}

export function hasBlockingIssues(issues: WorkflowPreflightIssue[]): boolean {
  return issues.some(issue => issue.severity === 'error')
}

export function exportRunMarkdown(run: WorkflowRun): string {
  const lines = [
    `# ${run.workflowName}`,
    '',
    `- Run: \`${run.id}\``,
    `- Status: ${run.status}`,
    `- Started: ${run.startedAt}`,
    ...(run.completedAt ? [`- Completed: ${run.completedAt}`] : []),
    ...(run.jiraIssueKey ? [`- Jira: ${run.jiraIssueKey}`] : []),
    ...(run.projectDir ? [`- Project: ${run.projectDir}`] : []),
    ...(run.notes ? [`- Notes: ${run.notes}`] : []),
    '',
    '## Prompt',
    '',
    run.initialPrompt,
    '',
  ]

  for (const [index, step] of run.steps.entries()) {
    lines.push(`## ${index + 1}. ${step.label}`, '')
    lines.push(`- Agent: ${step.agentSlug}`)
    lines.push(`- Status: ${step.status}`)
    if (step.review?.verdict) lines.push(`- Review: ${step.review.verdict} (${step.review.reviewer})`)
    if (step.error) lines.push(`- Error: ${step.error}`)
    if (step.output) {
      lines.push('', '### Output', '', step.output, '')
    }
    if (step.logs?.length) {
      lines.push('### Logs', '')
      for (const log of step.logs) {
        lines.push(`- ${new Date(log.timestamp).toISOString()} [${log.type}] ${log.message}`)
      }
      lines.push('')
    }
  }

  return lines.join('\n')
}

export function downloadTextFile(filename: string, content: string, mime = 'text/markdown') {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

export interface RunCompareRow {
  stepId: string
  label: string
  leftStatus: string
  rightStatus: string
  leftVerdict?: string
  rightVerdict?: string
  sameOutput: boolean
}

export function compareRuns(left: WorkflowRun, right: WorkflowRun): RunCompareRow[] {
  const ids = [...new Set([...left.steps.map(s => s.stepId), ...right.steps.map(s => s.stepId)])]
  return ids.map((stepId) => {
    const a = left.steps.find(step => step.stepId === stepId)
    const b = right.steps.find(step => step.stepId === stepId)
    return {
      stepId,
      label: a?.label || b?.label || stepId,
      leftStatus: a?.status || 'missing',
      rightStatus: b?.status || 'missing',
      leftVerdict: a?.review?.verdict,
      rightVerdict: b?.review?.verdict,
      sameOutput: (a?.output || '') === (b?.output || ''),
    }
  })
}

export function stepDurationMs(step: WorkflowRunStep): number {
  if (typeof step.durationMs === 'number') return step.durationMs
  if (step.startedAt && step.completedAt) return Math.max(0, step.completedAt - step.startedAt)
  return 0
}
