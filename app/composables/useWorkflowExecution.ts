import type {
  ReviewVerdict,
  StepExecution,
  StepLogEvent,
  StepToolEvent,
  Workflow,
  WorkflowAutomationOverride,
  WorkflowEdge,
  WorkflowInputMode,
  WorkflowRun,
  WorkflowRunOptions,
  WorkflowRunStatus,
  WorkflowRunStep,
  WorkflowStep,
} from '~/types'
import { ancestors, pathNodes, predecessors, resolvedLinks, successors } from '~/utils/workflowGraph'

export type WorkflowPauseReason = 'pause' | 'review' | 'escalated' | null

function parseReviewVerdict(text: string): ReviewVerdict {
  const match = text.match(/REVIEW_VERDICT\s*:\s*(APPROVED|APPROVE|PASS|CHANGES_REQUESTED|NEEDS_WORK|NEEDS WORK|REJECTED)/i)
  if (!match?.[1]) return 'pending'
  const token = match[1].toUpperCase().replace(/\s+/g, '_')
  if (token === 'APPROVED' || token === 'APPROVE' || token === 'PASS') return 'approved'
  return 'changes_requested'
}

function buildReviewContract(step: WorkflowStep): string {
  if (!step.review?.enabled) return ''
  const criteria = (step.review.criteria || []).map(c => c.trim()).filter(Boolean)
  const lines = [
    '## Formal Review Gate Contract',
    'You are executing a formal review gate in this workflow. Evaluate the work rigorously and objectively.',
  ]
  if (criteria.length) {
    lines.push('', '### Review Checklist')
    for (const item of criteria) {
      lines.push(`- [ ] ${item}`)
    }
  }
  lines.push(
    '',
    '### Required Verdict Line',
    'End your response with a standalone final line in this exact format:',
    '`REVIEW_VERDICT: APPROVED` — if all blocking criteria pass',
    '`REVIEW_VERDICT: CHANGES_REQUESTED` — if any blocking issues must be fixed before proceeding',
    'If `CHANGES_REQUESTED`, include a crisp list of blocking findings with file paths and concrete fixes required.',
  )
  return lines.join('\n')
}

export function useWorkflowExecution() {
  const steps = ref<StepExecution[]>([])
  const isRunning = ref(false)
  const isPaused = ref(false)
  const pausedReason = ref<WorkflowPauseReason>(null)
  const currentStepIndex = ref(-1)
  const isComplete = ref(false)
  const activeRunOptions = ref<WorkflowRunOptions>({})
  const currentRunId = ref<string | null>(null)

  const abortControllers = new Map<number, AbortController>()
  const inflight = new Set<number>()
  const explicitInputs = new Map<number, string>()
  const startSkipped = new Set<string>()
  const pauseQueue: Array<{ index: number; reason: Exclude<WorkflowPauseReason, null> }> = []
  let persistTimer: ReturnType<typeof setTimeout> | null = null
  let persistChain: Promise<void> = Promise.resolve()
  let _workflow: Workflow | null = null
  let _edges: WorkflowEdge[] = []
  let _projectDir: string | undefined
  let _jiraIssueKey: string | undefined
  let _automationOverride: WorkflowAutomationOverride = 'workflow'
  let _lastOutput = ''
  let _initialPrompt = ''
  let _runStartedAt = ''
  let _runStatus: WorkflowRunStatus = 'running'
  let haltNewSteps = false
  let cancelledRun = false
  let pumping = false
  let pumpQueued = false
  let runGeneration = 0

  function writeStep(index: number, patch: Partial<StepExecution>) {
    const current = steps.value[index]
    if (!current) return
    const next: StepExecution = { ...current, ...patch }
    if (patch.review) {
      const history = [...(current.reviewHistory || [])]
      const last = history[history.length - 1]
      if (!last || last.verdict !== patch.review.verdict || last.cycle !== patch.review.cycle || last.feedback !== patch.review.feedback) {
        history.push(patch.review)
      }
      next.reviewHistory = history
    }
    steps.value[index] = next
  }

  function appendLog(index: number, type: StepLogEvent['type'], message: string, detail?: string) {
    const current = steps.value[index]
    if (!current) return
    const logs = [...(current.logs || []), { timestamp: Date.now(), type, message, ...(detail ? { detail } : {}) }]
    writeStep(index, { logs: logs.slice(-250) })
  }

  function recordToolCall(index: number, event: StepToolEvent) {
    const current = steps.value[index]
    if (!current) return
    const existing = [...(current.toolCalls || [])]
    const match = event.id ? existing.findIndex(item => item.id === event.id) : -1
    if (match >= 0) existing[match] = { ...existing[match], ...event }
    else existing.push(event)
    writeStep(index, { toolCalls: existing.slice(-200) })
  }

  function snapshotSteps(): WorkflowRunStep[] {
    if (!_workflow) return []
    return _workflow.steps.map((step, index) => {
      const exec = steps.value[index]
      const durationMs = exec?.startedAt && exec?.completedAt ? exec.completedAt - exec.startedAt : undefined
      return {
        stepId: step.id,
        label: step.label,
        agentSlug: step.agentSlug,
        ...(step.phase ? { phase: step.phase } : {}),
        ...(step.model ? { model: step.model } : {}),
        status: exec?.status || 'pending',
        input: exec?.input || '',
        output: exec?.output || '',
        ...(exec?.thinking ? { thinking: exec.thinking } : {}),
        ...(exec?.error ? { error: exec.error } : {}),
        ...(exec?.startedAt ? { startedAt: exec.startedAt } : {}),
        ...(exec?.completedAt ? { completedAt: exec.completedAt } : {}),
        ...(exec?.sessionId ? { sessionId: exec.sessionId } : {}),
        ...(exec?.review ? { review: exec.review } : {}),
        ...(exec?.reviewHistory?.length ? { reviewHistory: [...exec.reviewHistory] } : {}),
        ...(exec?.reworkCount ? { reworkCount: exec.reworkCount } : {}),
        ...(exec?.skills?.length ? { skills: [...exec.skills] } : {}),
        ...(exec?.toolCalls?.length ? { toolCalls: [...exec.toolCalls] } : {}),
        ...(exec?.logs?.length ? { logs: [...exec.logs] } : {}),
        ...(durationMs !== undefined ? { durationMs } : {}),
      }
    })
  }

  function currentRunStatus(): WorkflowRunStatus {
    if (isRunning.value) return 'running'
    if (isPaused.value) return 'paused'
    if (isComplete.value) return 'completed'
    if (steps.value.some(step => step.status === 'failed' && step.error === 'Cancelled')) return 'cancelled'
    if (steps.value.some(step => step.status === 'failed')) return 'failed'
    return _runStatus
  }

  function buildRunPayload(status?: WorkflowRunStatus): Partial<WorkflowRun> {
    const nextStatus = status || currentRunStatus()
    _runStatus = nextStatus
    const startedMs = _runStartedAt ? new Date(_runStartedAt).getTime() : Date.now()
    const finished = nextStatus === 'completed' || nextStatus === 'failed' || nextStatus === 'cancelled'
    return {
      id: currentRunId.value || undefined,
      workflowName: _workflow?.name || '',
      status: nextStatus,
      initialPrompt: _initialPrompt,
      ...(_projectDir ? { projectDir: _projectDir } : {}),
      ...(_jiraIssueKey ? { jiraIssueKey: _jiraIssueKey } : {}),
      automationOverride: _automationOverride,
      startedAt: _runStartedAt,
      ...(finished ? { completedAt: new Date().toISOString(), durationMs: Date.now() - startedMs } : {}),
      steps: snapshotSteps(),
    }
  }

  function persistSoon() {
    if (persistTimer) return
    persistTimer = setTimeout(() => {
      persistTimer = null
      void persistRun(true)
    }, 1200)
  }

  async function persistRun(immediate = false, status?: WorkflowRunStatus) {
    if (!_workflow?.slug || !_initialPrompt) return
    if (!immediate) {
      persistSoon()
      return
    }
    if (persistTimer) {
      clearTimeout(persistTimer)
      persistTimer = null
    }

    persistChain = persistChain.then(async () => {
      const payload = buildRunPayload(status)
      try {
        if (!currentRunId.value) {
          const created = await $fetch<WorkflowRun>(`/api/workflows/${encodeURIComponent(_workflow!.slug)}/runs`, {
            method: 'POST',
            body: payload,
          })
          currentRunId.value = created.id
        } else {
          await $fetch(`/api/workflows/${encodeURIComponent(_workflow!.slug)}/runs/${encodeURIComponent(currentRunId.value)}`, {
            method: 'PUT',
            body: payload,
          })
        }
      } catch {
        // History persistence must not interrupt a live run
      }
    })
    await persistChain
  }

  function inputMode(step: WorkflowStep): WorkflowInputMode {
    return step.input || _workflow?.defaultInput || 'incoming'
  }

  function maxReworkCyclesFor(step: WorkflowStep): number {
    if (typeof step.review?.maxReworkCycles === 'number') return step.review.maxReworkCycles
    if (typeof _workflow?.reviewPolicy?.maxReworkCycles === 'number') return _workflow.reviewPolicy.maxReworkCycles
    return 2
  }

  function graphLinks(): WorkflowEdge[] {
    if (!_workflow) return []
    if (_edges.length) return _edges
    return resolvedLinks(_workflow.steps, []).map((link, index) => ({
      id: `seq-${link.source}-${link.target}-${index}`,
      source: link.source,
      target: link.target,
    }))
  }

  function stepIndexById(stepId: string): number {
    return _workflow?.steps.findIndex(step => step.id === stepId) ?? -1
  }

  function stepSettled(index: number): boolean {
    const exec = steps.value[index]
    const step = _workflow?.steps[index]
    if (!exec || !step) return false
    if (exec.status === 'completed' || exec.status === 'skipped') return true
    return exec.status === 'failed' && step.onFailure === 'continue'
  }

  function isReady(index: number): boolean {
    if (!_workflow || inflight.has(index)) return false
    if (steps.value[index]?.status !== 'pending') return false
    const step = _workflow.steps[index]
    if (!step) return false
    return predecessors(step.id, graphLinks()).every((predId) => {
      const predIndex = stepIndexById(predId)
      return predIndex < 0 || stepSettled(predIndex)
    })
  }

  function readyIndexes(): number[] {
    if (!_workflow) return []
    return _workflow.steps.map((_, index) => index).filter(index => isReady(index))
  }

  const runningCount = computed(() => steps.value.filter(step => step.status === 'running').length)

  const nextReadyLabels = computed(() => {
    if (!_workflow) return [] as string[]
    return readyIndexes()
      .map(index => _workflow!.steps[index]?.label)
      .filter((label): label is string => Boolean(label))
  })

  function shouldPauseAfter(step: WorkflowStep, _stepIndex: number): boolean {
    if (!_workflow || step.enabled === false) return false
    if (!successors(step.id, graphLinks()).length) return false

    if (_automationOverride === 'step-by-step') return true
    if (_automationOverride === 'auto-except-gates') {
      return Boolean(step.review?.enabled && step.review.mode !== 'agent')
    }

    if (step.pause === 'always') return true
    if (step.pause === 'never') return false
    return _workflow.pauseBetweenSteps !== false
  }

  /** Output of a step, walking back through skipped steps. */
  function collectedOutput(stepId: string, seen: Set<string>): string | null {
    if (!_workflow || seen.has(stepId)) return null
    seen.add(stepId)
    const step = _workflow.steps.find(item => item.id === stepId)
    if (!step) return null
    if (step.enabled === false) {
      const parts = graphLinks()
        .filter(edge => edge.target === stepId)
        .map(edge => collectedOutput(edge.source, seen))
        .filter((part): part is string => !!part)
      return parts.join('\n\n') || null
    }
    const index = _workflow.steps.findIndex(item => item.id === stepId)
    const output = steps.value[index]?.output?.trim()
    return output || null
  }

  /** Output of the steps that link into this one. Null when the step starts from the user's prompt. */
  function predecessorInput(stepIndex: number): string | null {
    if (!_workflow) return null
    const step = _workflow.steps[stepIndex]
    if (!step) return null
    const incoming = graphLinks().filter(edge => edge.target === step.id)
    if (!incoming.length) return null
    const parts: string[] = []
    for (const edge of incoming) {
      const output = collectedOutput(edge.source, new Set())
      if (!output) continue
      const pred = _workflow.steps.find(item => item.id === edge.source)
      parts.push(incoming.length > 1 ? `From ${pred?.label || 'Previous step'}:\n${output}` : output)
    }
    return parts.join('\n\n') || null
  }

  function resolveBody(stepIndex: number, explicit?: string) {
    if (explicit !== undefined) return explicit
    const step = _workflow?.steps[stepIndex]
    if (!step) return _initialPrompt
    const incoming = predecessorInput(stepIndex)
    const mode = inputMode(step)
    if (mode === 'prompt') return _initialPrompt
    if (mode === 'instructions') return ''
    if (mode === 'both') {
      const parts = [`Original request:\n${_initialPrompt}`]
      if (incoming) parts.push(incoming)
      return parts.join('\n\n')
    }
    return incoming || _initialPrompt
  }

  function messageFor(step: WorkflowStep, body: string, explicit: boolean) {
    const sections: string[] = []
    if (_jiraIssueKey) {
      sections.push(`Jira Ticket: ${_jiraIssueKey}`)
    }
    const prompt = step.prompt?.trim()
    if (prompt) sections.push(prompt)

    const reviewContract = buildReviewContract(step)
    if (reviewContract) sections.push(reviewContract)

    if (!explicit && inputMode(step) === 'instructions') {
      return sections.join('\n\n') || _initialPrompt
    }

    const text = body.trim()
    if (text) sections.push(text)
    return sections.join('\n\n') || _initialPrompt
  }

  function enqueuePause(index: number, reason: Exclude<WorkflowPauseReason, null>) {
    if (pauseQueue.some(item => item.index === index)) return
    pauseQueue.push({ index, reason })
  }

  function presentPause(item: { index: number; reason: Exclude<WorkflowPauseReason, null> }) {
    currentStepIndex.value = item.index
    isRunning.value = false
    isPaused.value = true
    pausedReason.value = item.reason
    void persistRun(true, 'paused')
  }

  function skipPendingSteps() {
    if (!_workflow) return
    for (let index = 0; index < _workflow.steps.length; index++) {
      if (steps.value[index]?.status === 'pending') {
        writeStep(index, { status: 'skipped' })
      }
    }
  }

  function finalizeRun(status: WorkflowRunStatus) {
    isRunning.value = false
    isPaused.value = false
    pausedReason.value = null
    isComplete.value = status === 'completed'
    if (status !== 'completed') skipPendingSteps()
    void persistRun(true, status)
  }

  function resetScheduler() {
    abortControllers.clear()
    inflight.clear()
    explicitInputs.clear()
    startSkipped.clear()
    pauseQueue.length = 0
    haltNewSteps = false
    cancelledRun = false
    pumping = false
    pumpQueued = false
    runGeneration += 1
  }

  async function settleIdle() {
    if (cancelledRun || inflight.size) return
    if (pauseQueue.length) {
      presentPause(pauseQueue.shift()!)
      return
    }
    if (haltNewSteps) {
      finalizeRun(cancelledRun ? 'cancelled' : 'failed')
      return
    }
    const pending = steps.value.some(step => step.status === 'pending')
    if (pending && !readyIndexes().length) {
      for (let index = 0; index < steps.value.length; index++) {
        if (steps.value[index]?.status === 'pending') {
          writeStep(index, { status: 'failed', error: 'This step never became ready. Check the graph for a cycle or a missing predecessor.', completedAt: Date.now() })
        }
      }
      finalizeRun('failed')
      return
    }
    if (!pending && !steps.value.some(step => step.status === 'running')) {
      const hardFail = steps.value.some((step, index) => step.status === 'failed' && _workflow?.steps[index]?.onFailure !== 'continue')
      finalizeRun(hardFail ? 'failed' : 'completed')
    }
  }

  function routeToRework(reviewStepIndex: number, targetStepId: string | undefined, feedback: string, reviewer: 'agent' | 'human') {
    if (!_workflow) return false
    const reviewStep = _workflow.steps[reviewStepIndex]
    if (!reviewStep) return false

    const targetIndex = targetStepId
      ? _workflow.steps.findIndex(s => s.id === targetStepId)
      : reviewStepIndex
    const targetStep = _workflow.steps[targetIndex >= 0 ? targetIndex : reviewStepIndex]
    const effectiveTarget = targetStep ? stepIndexById(targetStep.id) : reviewStepIndex
    const resetIds = pathNodes(targetStep?.id || reviewStep.id, reviewStep.id, graphLinks())

    const nextCycle = (steps.value[reviewStepIndex]?.reworkCount || 0) + 1
    writeStep(reviewStepIndex, {
      reworkCount: nextCycle,
      review: {
        verdict: 'changes_requested',
        reviewer,
        feedback,
        cycle: nextCycle,
        reviewedAt: Date.now(),
      },
    })
    appendLog(reviewStepIndex, 'rework', `Rework cycle #${nextCycle} requested by ${reviewer}`, feedback.slice(0, 4000))
    void persistRun(true)

    for (const step of _workflow.steps) {
      if (!resetIds.has(step.id)) continue
      const index = stepIndexById(step.id)
      const prevRework = steps.value[index]?.reworkCount || 0
      const prevReview = index === reviewStepIndex ? steps.value[index]?.review : undefined
      writeStep(index, {
        status: 'pending',
        output: '',
        error: undefined,
        startedAt: undefined,
        completedAt: undefined,
        reworkCount: prevRework,
        ...(prevReview ? { review: prevReview } : {}),
      })
    }

    const reworkInput = [
      `## Rework Requested (Cycle #${nextCycle})`,
      `Changes were requested at review gate **${reviewStep.label}**.`,
      '',
      '### Review Findings & Required Changes',
      feedback,
      '',
      '### Original Request',
      _initialPrompt,
    ].join('\n')

    explicitInputs.set(effectiveTarget, reworkInput)
    isPaused.value = false
    pausedReason.value = null
    void pumpReady()
    return true
  }

  async function finishStep(stepIndex: number) {
    if (!_workflow || cancelledRun) return
    const step = _workflow.steps[stepIndex]
    if (!step) return
    const output = steps.value[stepIndex]?.output || ''
    const skipped = steps.value[stepIndex]?.status === 'skipped'

    if (!skipped && step.enabled !== false && step.review?.enabled) {
      const mode = step.review.mode || _workflow.reviewPolicy?.defaultMode || 'both'
      const agentVerdict = parseReviewVerdict(output)
      const currentCycle = (steps.value[stepIndex]?.reworkCount || 0) + 1

      if (mode === 'agent') {
        writeStep(stepIndex, {
          review: {
            verdict: agentVerdict,
            reviewer: 'agent',
            cycle: currentCycle,
            reviewedAt: Date.now(),
          },
        })
        appendLog(stepIndex, 'review', `Agent verdict: ${agentVerdict.replace('_', ' ')}`)
        void persistRun(true)

        if (agentVerdict === 'changes_requested') {
          const maxCycles = maxReworkCyclesFor(step)
          const usedCycles = steps.value[stepIndex]?.reworkCount || 0
          if (step.review.reworkTargetStepId && usedCycles < maxCycles) {
            routeToRework(stepIndex, step.review.reworkTargetStepId, output, 'agent')
            return
          }
          enqueuePause(stepIndex, 'escalated')
          return
        }

        if (agentVerdict === 'pending') {
          enqueuePause(stepIndex, 'review')
          return
        }
      } else {
        writeStep(stepIndex, {
          review: {
            verdict: mode === 'both' ? agentVerdict : 'pending',
            reviewer: mode === 'both' ? 'agent' : 'human',
            cycle: currentCycle,
            reviewedAt: Date.now(),
          },
        })
        appendLog(stepIndex, 'review', `Waiting for human sign-off (${mode})`)
        enqueuePause(stepIndex, 'review')
        return
      }
    }

    if (shouldPauseAfter(step, stepIndex)) {
      enqueuePause(stepIndex, 'pause')
    }
  }

  async function executeStep(stepIndex: number, explicit?: string, generation = runGeneration) {
    if (!_workflow || generation !== runGeneration) return
    const step = _workflow.steps[stepIndex]
    if (!step) return

    currentStepIndex.value = stepIndex
    const forced = explicit ?? explicitInputs.get(stepIndex)
    explicitInputs.delete(stepIndex)

    if (step.enabled === false) {
      writeStep(stepIndex, { status: 'skipped', input: '', output: '', completedAt: Date.now() })
      appendLog(stepIndex, 'info', 'Step skipped because it is disabled')
      void persistRun(true)
      await finishStep(stepIndex)
      return
    }

    const content = messageFor(step, resolveBody(stepIndex, forced), forced !== undefined)
    writeStep(stepIndex, { status: 'running', input: content, startedAt: Date.now(), skills: step.skills, thinking: '' })
    appendLog(stepIndex, 'info', `Started ${step.label} with ${step.agentSlug}`)
    isRunning.value = true
    isPaused.value = false
    pausedReason.value = null
    void persistRun(true, 'running')

    const controller = new AbortController()
    abortControllers.set(stepIndex, controller)

    try {
      const response = await $fetch<ReadableStream>('/api/chat', {
        method: 'POST',
        body: {
          messages: [{ role: 'user', content }],
          agentSlug: step.agentSlug,
          workflowMode: true,
          ...(step.model ? { model: step.model } : {}),
          ...(step.maxTurns ? { maxTurns: step.maxTurns } : {}),
          ...(step.skills?.length ? { skills: step.skills } : {}),
          ...(_projectDir ? { projectDir: _projectDir } : {}),
          ...(_workflow.projectConfig ? { projectConfig: _workflow.projectConfig } : {}),
          ...(_jiraIssueKey ? { jiraIssueKey: _jiraIssueKey } : {}),
        },
        signal: controller.signal,
        responseType: 'stream',
      })

      const reader = (response as unknown as ReadableStream).getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let resultText = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() || ''

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          try {
            const data = JSON.parse(line.slice(6))
            if (data.type === 'text_delta') {
              resultText += data.text
              writeStep(stepIndex, { output: resultText })
              persistSoon()
            } else if (data.type === 'thinking_delta' && data.text) {
              const thinking = `${steps.value[stepIndex]?.thinking || ''}${data.text}`.slice(-20_000)
              writeStep(stepIndex, { thinking })
              persistSoon()
            } else if (data.type === 'session' && data.sessionId) {
              writeStep(stepIndex, { sessionId: data.sessionId })
              appendLog(stepIndex, 'info', `Session ${data.sessionId}`)
            } else if (data.type === 'tool_call') {
              recordToolCall(stepIndex, {
                id: data.id,
                toolName: data.toolName || 'tool',
                input: data.input,
                timestamp: Date.now(),
              })
              appendLog(stepIndex, 'tool_call', data.toolName || 'tool', typeof data.input === 'string' ? data.input : JSON.stringify(data.input ?? {}, null, 2).slice(0, 4000))
              persistSoon()
            } else if (data.type === 'tool_result') {
              recordToolCall(stepIndex, {
                id: data.id,
                toolName: data.toolName || 'tool',
                result: data.result,
                isError: Boolean(data.isError),
                timestamp: Date.now(),
              })
              appendLog(stepIndex, 'tool_result', `${data.toolName || 'tool'} ${data.isError ? 'failed' : 'returned'}`)
              persistSoon()
            } else if (data.type === 'tool_progress' && data.toolName) {
              recordToolCall(stepIndex, {
                id: data.id,
                toolName: data.toolName,
                elapsed: data.elapsed,
                timestamp: Date.now(),
              })
            } else if (data.type === 'result') {
              resultText = data.text
              writeStep(stepIndex, { output: resultText })
            } else if (data.type === 'error') {
              throw new Error(data.message)
            }
          } catch (e) {
            if (e instanceof SyntaxError) continue
            throw e
          }
        }
      }

      if (generation !== runGeneration || cancelledRun) return
      writeStep(stepIndex, { status: 'completed', output: resultText, completedAt: Date.now() })
      appendLog(stepIndex, 'info', `Completed ${step.label}`)
      _lastOutput = resultText
      void persistRun(true)
      await finishStep(stepIndex)
    } catch (err: unknown) {
      if (generation !== runGeneration) return
      const cancelled = cancelledRun || (err instanceof Error && err.name === 'AbortError')
      if (cancelled) {
        writeStep(stepIndex, { status: 'failed', error: 'Cancelled', completedAt: Date.now() })
        appendLog(stepIndex, 'error', 'Cancelled')
        return
      }
      const message = err instanceof Error ? err.message : 'Unknown error'
      writeStep(stepIndex, { status: 'failed', error: message, completedAt: Date.now() })
      appendLog(stepIndex, 'error', message)
      if (step.onFailure === 'continue') {
        _lastOutput = steps.value[stepIndex]?.output || _lastOutput
        void persistRun(true)
        await finishStep(stepIndex)
      } else {
        haltNewSteps = true
        currentStepIndex.value = stepIndex
        void persistRun(true)
      }
    } finally {
      abortControllers.delete(stepIndex)
    }
  }

  function launchStep(stepIndex: number) {
    if (inflight.has(stepIndex) || haltNewSteps || cancelledRun) return
    const generation = runGeneration
    inflight.add(stepIndex)
    void executeStep(stepIndex, undefined, generation).finally(() => {
      inflight.delete(stepIndex)
      if (generation !== runGeneration) return
      void pumpReady()
    })
  }

  async function pumpReady() {
    if (!_workflow || cancelledRun) return
    if (pumping) {
      pumpQueued = true
      return
    }
    pumping = true
    try {
      do {
        pumpQueued = false
        if (isPaused.value) break
        if (!haltNewSteps && !pauseQueue.length) {
          for (const index of readyIndexes()) launchStep(index)
        }
      } while (pumpQueued)
      if (!inflight.size) await settleIdle()
    } finally {
      pumping = false
      if (pumpQueued && !cancelledRun) void pumpReady()
    }
  }

  async function advanceAfterPause() {
    isPaused.value = false
    pausedReason.value = null
    isComplete.value = false
    if (pauseQueue.length) {
      presentPause(pauseQueue.shift()!)
      return
    }
    await pumpReady()
  }

  async function run(workflow: Workflow, initialPrompt: string, optionsOrDir?: string | WorkflowRunOptions) {
    if (isRunning.value) return
    resetScheduler()
    _workflow = workflow
    _edges = workflow.edges || []
    const opts: WorkflowRunOptions = typeof optionsOrDir === 'string'
      ? { projectDir: optionsOrDir }
      : (optionsOrDir || {})
    const { workingDir } = useWorkingDir()
    _projectDir = opts.projectDir || workflow.projectConfig?.projectDir || workingDir.value || undefined
    _jiraIssueKey = opts.jiraIssueKey || workflow.projectConfig?.jira?.defaultIssueKey || undefined
    _automationOverride = opts.automationOverride || 'workflow'
    activeRunOptions.value = {
      projectDir: _projectDir,
      jiraIssueKey: _jiraIssueKey,
      automationOverride: _automationOverride,
    }
    _lastOutput = ''
    _initialPrompt = initialPrompt
    _runStartedAt = new Date().toISOString()
    _runStatus = 'running'
    currentRunId.value = null
    isComplete.value = false
    isPaused.value = false
    pausedReason.value = null

    const links = graphLinks()
    const startId = opts.startAtStepId && workflow.steps.some(step => step.id === opts.startAtStepId)
      ? opts.startAtStepId
      : undefined
    const skippedAncestors = startId ? ancestors(startId, links) : new Set<string>()

    steps.value = workflow.steps.map((s) => {
      const skipped = skippedAncestors.has(s.id)
      if (skipped) startSkipped.add(s.id)
      return {
        stepId: s.id,
        status: skipped ? 'skipped' as const : 'pending' as const,
        input: '',
        output: '',
        reworkCount: 0,
        skills: s.skills,
        logs: skipped ? [{ timestamp: Date.now(), type: 'info' as const, message: 'Skipped because the run started from a later step' }] : [],
        toolCalls: [],
        reviewHistory: [],
      }
    })

    await persistRun(true, 'running')
    await pumpReady()
  }

  async function restoreRun(workflow: Workflow, run: WorkflowRun) {
    if (isRunning.value) return
    resetScheduler()
    _workflow = workflow
    _edges = workflow.edges || []
    _projectDir = run.projectDir
    _jiraIssueKey = run.jiraIssueKey
    _automationOverride = run.automationOverride || 'workflow'
    activeRunOptions.value = {
      projectDir: _projectDir,
      jiraIssueKey: _jiraIssueKey,
      automationOverride: _automationOverride,
    }
    _initialPrompt = run.initialPrompt
    _runStartedAt = run.startedAt
    currentRunId.value = run.id
    isComplete.value = run.status === 'completed'
    isRunning.value = false

    steps.value = workflow.steps.map((step) => {
      const saved = run.steps.find(item => item.stepId === step.id)
      const interrupted = saved?.status === 'running'
      return {
        stepId: step.id,
        status: interrupted ? 'failed' as const : (saved?.status || 'pending'),
        input: saved?.input || '',
        output: saved?.output || '',
        thinking: saved?.thinking,
        error: interrupted ? 'Interrupted before this step finished' : saved?.error,
        startedAt: saved?.startedAt,
        completedAt: saved?.completedAt,
        sessionId: saved?.sessionId,
        review: saved?.review,
        reviewHistory: saved?.reviewHistory ? [...saved.reviewHistory] : [],
        reworkCount: saved?.reworkCount || 0,
        skills: saved?.skills || step.skills,
        toolCalls: saved?.toolCalls ? [...saved.toolCalls] : [],
        logs: saved?.logs ? [...saved.logs] : [],
      }
    })

    const reviewIndex = workflow.steps.findIndex((step, index) =>
      Boolean(step.review?.enabled)
      && steps.value[index]?.status === 'completed'
      && steps.value[index]?.review?.verdict !== 'approved',
    )
    const failedIndex = steps.value.findIndex(step => step.status === 'failed')
    const lastCompleted = [...steps.value].map((step, index) => ({ step, index })).reverse().find(item => item.step.status === 'completed' || item.step.status === 'skipped')
    currentStepIndex.value = reviewIndex >= 0
      ? reviewIndex
      : failedIndex >= 0
        ? failedIndex
        : lastCompleted?.index ?? 0
    _lastOutput = [...steps.value].reverse().find(step => step.output)?.output || steps.value[currentStepIndex.value]?.output || ''

    if (run.status === 'completed') {
      isPaused.value = false
      pausedReason.value = null
      _runStatus = 'completed'
      return
    }

    if (run.status === 'cancelled' || run.status === 'failed' || failedIndex >= 0) {
      isPaused.value = false
      pausedReason.value = null
      _runStatus = run.status === 'cancelled' ? 'cancelled' : 'failed'
      return
    }

    isPaused.value = true
    const current = workflow.steps[currentStepIndex.value]
    pausedReason.value = current?.review?.enabled ? (steps.value[currentStepIndex.value]?.review?.verdict === 'changes_requested' ? 'escalated' : 'review') : 'pause'
    _runStatus = 'paused'
    await persistRun(true, 'paused')
  }

  async function retryCurrentStep() {
    if (!_workflow || isRunning.value) return
    const idx = currentStepIndex.value
    if (idx < 0) return
    for (let index = 0; index < _workflow.steps.length; index++) {
      const step = _workflow.steps[index]
      const exec = steps.value[index]
      if (!step || !exec) continue
      if (exec.status === 'skipped' && step.enabled !== false && !startSkipped.has(step.id)) {
        writeStep(index, { status: 'pending', error: undefined, completedAt: undefined })
      }
    }
    writeStep(idx, { status: 'pending', error: undefined, completedAt: undefined, output: '' })
    appendLog(idx, 'info', 'Retrying this step')
    explicitInputs.set(idx, steps.value[idx]?.input || _initialPrompt)
    isComplete.value = false
    haltNewSteps = false
    cancelledRun = false
    await pumpReady()
  }

  async function skipCurrentStep() {
    if (!_workflow || isRunning.value) return
    const idx = currentStepIndex.value
    const step = _workflow.steps[idx]
    if (!step) return
    writeStep(idx, { status: 'skipped', completedAt: Date.now() })
    appendLog(idx, 'info', `Skipped ${step.label}`)
    await persistRun(true)
    await advanceAfterPause()
  }

  async function continueWorkflow() {
    if (!_workflow || !isPaused.value) return
    await advanceAfterPause()
  }

  async function approveReview(note?: string) {
    if (!_workflow || !isPaused.value) return
    const idx = currentStepIndex.value
    const step = _workflow.steps[idx]
    if (!step) return

    const cycle = (steps.value[idx]?.reworkCount || 0) + 1
    writeStep(idx, {
      review: {
        verdict: 'approved',
        reviewer: step.review?.mode === 'both' ? 'both' : 'human',
        ...(note?.trim() ? { feedback: note.trim() } : {}),
        cycle,
        reviewedAt: Date.now(),
      },
    })
    appendLog(idx, 'review', 'Human approved this review gate', note?.trim())
    if (note?.trim()) {
      const combined = `${steps.value[idx]?.output || ''}\n\nReviewer sign-off note:\n${note.trim()}`
      writeStep(idx, { output: combined })
      _lastOutput = combined
    }
    void persistRun(true)
    await advanceAfterPause()
  }

  async function requestChanges(feedback: string, targetStepId?: string) {
    if (!_workflow || !isPaused.value) return
    const idx = currentStepIndex.value
    const step = _workflow.steps[idx]
    if (!step || !feedback.trim()) return

    routeToRework(idx, targetStepId || step.review?.reworkTargetStepId, feedback.trim(), 'human')
  }

  async function continueWith(text: string) {
    if (!_workflow || !isPaused.value) return
    const idx = currentStepIndex.value
    writeStep(idx, { output: text })
    _lastOutput = text
    await advanceAfterPause()
  }

  async function respondToStep(reply: string) {
    if (!_workflow || !isPaused.value) return
    const idx = currentStepIndex.value
    const combinedInput = `Previous agent output:\n${_lastOutput}\n\nUser response:\n${reply}`
    writeStep(idx, { status: 'pending', output: '', error: undefined, completedAt: undefined })
    explicitInputs.set(idx, combinedInput)
    isPaused.value = false
    pausedReason.value = null
    await pumpReady()
  }

  function stop() {
    cancelledRun = true
    haltNewSteps = true
    runGeneration += 1
    for (const controller of abortControllers.values()) controller.abort()
    abortControllers.clear()
    inflight.clear()
    pauseQueue.length = 0
    isRunning.value = false
    isPaused.value = false
    pausedReason.value = null
    skipPendingSteps()
    void persistRun(true, 'cancelled')
  }

  return {
    steps: readonly(steps),
    isRunning: readonly(isRunning),
    isPaused: readonly(isPaused),
    pausedReason: readonly(pausedReason),
    isComplete: readonly(isComplete),
    currentStepIndex: readonly(currentStepIndex),
    currentRunId: readonly(currentRunId),
    activeRunOptions: readonly(activeRunOptions),
    runningCount,
    nextReadyLabels,
    run,
    restoreRun,
    retryCurrentStep,
    skipCurrentStep,
    continueWorkflow,
    continueWith,
    respondToStep,
    approveReview,
    requestChanges,
    stop,
  }
}
