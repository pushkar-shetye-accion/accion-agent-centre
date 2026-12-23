import type { WorkflowRun, WorkflowRunSummary } from '~/types'

export function useWorkflowRuns() {
  async function listForWorkflow(slug: string): Promise<WorkflowRunSummary[]> {
    return await $fetch<WorkflowRunSummary[]>(`/api/workflows/${encodeURIComponent(slug)}/runs`)
  }

  async function listAll(limit = 50): Promise<WorkflowRunSummary[]> {
    return await $fetch<WorkflowRunSummary[]>('/api/workflows/runs', {
      query: { limit },
    })
  }

  async function fetchOne(slug: string, runId: string): Promise<WorkflowRun> {
    return await $fetch<WorkflowRun>(`/api/workflows/${encodeURIComponent(slug)}/runs/${encodeURIComponent(runId)}`)
  }

  async function create(slug: string, payload: Partial<WorkflowRun>): Promise<WorkflowRun> {
    return await $fetch<WorkflowRun>(`/api/workflows/${encodeURIComponent(slug)}/runs`, {
      method: 'POST',
      body: payload,
    })
  }

  async function update(slug: string, runId: string, payload: Partial<WorkflowRun>): Promise<WorkflowRun> {
    return await $fetch<WorkflowRun>(`/api/workflows/${encodeURIComponent(slug)}/runs/${encodeURIComponent(runId)}`, {
      method: 'PUT',
      body: payload,
    })
  }

  async function remove(slug: string, runId: string): Promise<void> {
    await $fetch(`/api/workflows/${encodeURIComponent(slug)}/runs/${encodeURIComponent(runId)}`, {
      method: 'DELETE',
    })
  }

  return {
    listForWorkflow,
    listAll,
    fetchOne,
    create,
    update,
    remove,
  }
}
