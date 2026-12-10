import type { Workflow, WorkflowEdge, WorkflowInputMode, WorkflowStep, StepExecution } from '~/types'

export function useWorkflowExecution() {
  const steps = ref<StepExecution[]>([])
  const isRunning = ref(false)
  const isPaused = ref(false)
  const currentStepIndex = ref(-1)
  const isComplete = ref(false)
  let abortController: AbortController | null = null
  let _workflow: Workflow | null = null
  let _edges: WorkflowEdge[] = []
  let _projectDir: string | undefined
  let _lastOutput = ''
  let _initialPrompt = ''

  function writeStep(index: number, patch: Partial<StepExecution>) {
    const current = steps.value[index]
    if (!current) return
    steps.value[index] = { ...current, ...patch }
  }

  function inputMode(step: WorkflowStep): WorkflowInputMode {
    return step.input || _workflow?.defaultInput || 'incoming'
  }

  function shouldPauseAfter(step: WorkflowStep, stepIndex: number) {
    if (!_workflow || step.enabled === false) return false
    if (stepIndex >= _workflow.steps.length - 1) return false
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
      const parts = _edges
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
    const incoming = _edges.filter(edge => edge.target === step.id)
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
    const prompt = step.prompt?.trim()
    if (!explicit && inputMode(step) === 'instructions') return prompt || _initialPrompt
    const text = body.trim()
    if (prompt && text) return `${prompt}\n\n${text}`
    return prompt || text || _initialPrompt
  }

  async function finishStep(stepIndex: number) {
    if (!_workflow) return
    const step = _workflow.steps[stepIndex]
    if (!step) return
    const nextIndex = stepIndex + 1
    if (nextIndex >= _workflow.steps.length) {
      isRunning.value = false
      isPaused.value = false
      isComplete.value = true
      return
    }
    if (shouldPauseAfter(step, stepIndex)) {
      isRunning.value = false
      isPaused.value = true
      return
    }
    await executeStep(nextIndex)
  }

  async function executeStep(stepIndex: number, explicit?: string) {
    if (!_workflow) return
    const step = _workflow.steps[stepIndex]
    if (!step) return

    currentStepIndex.value = stepIndex
    if (step.enabled === false) {
      writeStep(stepIndex, { status: 'skipped', input: '', output: '', completedAt: Date.now() })
      isRunning.value = false
      isPaused.value = false
      await finishStep(stepIndex)
      return
    }

    const content = messageFor(step, resolveBody(stepIndex, explicit), explicit !== undefined)
    writeStep(stepIndex, { status: 'running', input: content, startedAt: Date.now() })
    isRunning.value = true
    isPaused.value = false

    abortController = new AbortController()

    try {
      const response = await $fetch<ReadableStream>('/api/chat', {
        method: 'POST',
        body: {
          messages: [{ role: 'user', content }],
          agentSlug: step.agentSlug,
          ...(step.model ? { model: step.model } : {}),
          ...(step.maxTurns ? { maxTurns: step.maxTurns } : {}),
          ...(_projectDir ? { projectDir: _projectDir } : {}),
        },
        signal: abortController.signal,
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

      writeStep(stepIndex, { status: 'completed', output: resultText, completedAt: Date.now() })
      _lastOutput = resultText
      await finishStep(stepIndex)
    } catch (err: unknown) {
      const cancelled = err instanceof Error && err.name === 'AbortError'
      if (cancelled) {
        writeStep(stepIndex, { status: 'failed', error: 'Cancelled', completedAt: Date.now() })
      } else {
        writeStep(stepIndex, { status: 'failed', error: err instanceof Error ? err.message : 'Unknown error', completedAt: Date.now() })
      }
      if (!cancelled && step.onFailure === 'continue') {
        _lastOutput = steps.value[stepIndex]?.output || _lastOutput
        await finishStep(stepIndex)
      } else {
        for (let j = stepIndex + 1; j < _workflow.steps.length; j++) {
          writeStep(j, { status: 'skipped' })
        }
        isRunning.value = false
        isPaused.value = false
      }
    }

    abortController = null
  }

  async function run(workflow: Workflow, initialPrompt: string, projectDir?: string) {
    if (isRunning.value) return
    _workflow = workflow
    _edges = workflow.edges || []
    const { workingDir } = useWorkingDir()
    _projectDir = projectDir || workingDir.value || undefined
    _lastOutput = ''
    _initialPrompt = initialPrompt
    isComplete.value = false

    steps.value = workflow.steps.map(s => ({
      stepId: s.id,
      status: 'pending' as const,
      input: '',
      output: '',
    }))

    await executeStep(0)
  }

  // Continue to next step using that step's input setting
  async function continueWorkflow() {
    if (!_workflow || !isPaused.value) return
    const nextIndex = currentStepIndex.value + 1
    if (nextIndex >= _workflow.steps.length) return
    await executeStep(nextIndex)
  }

  // Continue to next step with edited/custom text
  async function continueWith(text: string) {
    if (!_workflow || !isPaused.value) return
    const nextIndex = currentStepIndex.value + 1
    if (nextIndex >= _workflow.steps.length) return
    _lastOutput = text
    await executeStep(nextIndex, text)
  }

  // Re-run the current step with a user reply (for when agent asked questions)
  async function respondToStep(reply: string) {
    if (!_workflow || !isPaused.value) return
    const idx = currentStepIndex.value
    // Combine the agent's output + user reply as the new input for the SAME step
    const combinedInput = `Previous agent output:\n${_lastOutput}\n\nUser response:\n${reply}`
    writeStep(idx, { status: 'pending', output: '', error: undefined, completedAt: undefined })
    await executeStep(idx, combinedInput)
  }

  function stop() {
    abortController?.abort()
    isRunning.value = false
    isPaused.value = false
    if (_workflow) {
      for (let j = currentStepIndex.value + 1; j < _workflow.steps.length; j++) {
        if (steps.value[j]?.status === 'pending') {
          writeStep(j, { status: 'skipped' })
        }
      }
    }
  }

  return {
    steps: readonly(steps),
    isRunning: readonly(isRunning),
    isPaused: readonly(isPaused),
    isComplete: readonly(isComplete),
    currentStepIndex: readonly(currentStepIndex),
    run,
    continueWorkflow,
    continueWith,
    respondToStep,
    stop,
  }
}
