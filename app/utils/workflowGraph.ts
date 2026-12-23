export interface GraphStep {
  id: string
}

export interface GraphLink {
  source: string
  target: string
}

/** Chain steps in array order. Used when a saved workflow has no edges yet. */
export function sequentialLinks<T extends GraphStep>(steps: T[]): GraphLink[] {
  const links: GraphLink[] = []
  for (let i = 0; i < steps.length - 1; i++) {
    const current = steps[i]
    const next = steps[i + 1]
    if (!current || !next) continue
    links.push({
      source: current.id,
      target: next.id,
    })
  }
  return links
}

/** Saved edges, or a sequential chain when the workflow has none. */
export function resolvedLinks<T extends GraphStep>(steps: T[], edges: GraphLink[] | undefined): GraphLink[] {
  return edges?.length ? edges : sequentialLinks(steps)
}

export function predecessors(stepId: string, edges: GraphLink[]): string[] {
  return edges.filter(edge => edge.target === stepId && edge.source !== stepId).map(edge => edge.source)
}

export function successors(stepId: string, edges: GraphLink[]): string[] {
  return edges.filter(edge => edge.source === stepId && edge.target !== stepId).map(edge => edge.target)
}

function reachable(startId: string, edges: GraphLink[], direction: 'forward' | 'back'): Set<string> {
  const seen = new Set<string>()
  const queue = [startId]
  while (queue.length) {
    const id = queue.shift()!
    const next = direction === 'forward' ? successors(id, edges) : predecessors(id, edges)
    for (const nextId of next) {
      if (seen.has(nextId)) continue
      seen.add(nextId)
      queue.push(nextId)
    }
  }
  return seen
}

export function ancestors(stepId: string, edges: GraphLink[]): Set<string> {
  return reachable(stepId, edges, 'back')
}

export function descendants(stepId: string, edges: GraphLink[]): Set<string> {
  return reachable(stepId, edges, 'forward')
}

/** Steps on any path from `fromId` to `toId`, including both ends. */
export function pathNodes(fromId: string, toId: string, edges: GraphLink[]): Set<string> {
  const nodes = new Set<string>([fromId])
  if (fromId === toId) return nodes
  const forward = descendants(fromId, edges)
  const back = ancestors(toId, edges)
  for (const id of forward) {
    if (id === toId || back.has(id)) nodes.add(id)
  }
  if (forward.has(toId) || fromId === toId) nodes.add(toId)
  return nodes
}

export function hasCycle<T extends GraphStep>(steps: T[], edges: GraphLink[]): boolean {
  if (steps.length < 2 || edges.length < 2) return false
  const ids = new Set(steps.map(step => step.id))
  const incoming = new Map(steps.map(step => [step.id, 0]))
  const outgoing = new Map<string, string[]>(steps.map(step => [step.id, []]))

  for (const edge of edges) {
    if (!ids.has(edge.source) || !ids.has(edge.target) || edge.source === edge.target) continue
    incoming.set(edge.target, (incoming.get(edge.target) || 0) + 1)
    outgoing.get(edge.source)!.push(edge.target)
  }

  const queue = steps.filter(step => incoming.get(step.id) === 0).map(step => step.id)
  let visited = 0
  while (queue.length) {
    const id = queue.shift()!
    visited += 1
    for (const next of outgoing.get(id) || []) {
      const left = (incoming.get(next) || 0) - 1
      incoming.set(next, left)
      if (left === 0) queue.push(next)
    }
  }
  return visited < steps.length
}

/** True when a step fans out to more than one successor, or joins more than one predecessor. */
export function hasParallelBranches(edges: GraphLink[]): boolean {
  const outgoing = new Map<string, number>()
  const incoming = new Map<string, number>()
  for (const edge of edges) {
    if (edge.source === edge.target) continue
    outgoing.set(edge.source, (outgoing.get(edge.source) || 0) + 1)
    incoming.set(edge.target, (incoming.get(edge.target) || 0) + 1)
  }
  return [...outgoing.values()].some(count => count > 1) || [...incoming.values()].some(count => count > 1)
}

export function isParallelBranch(stepId: string, edges: GraphLink[]): boolean {
  return predecessors(stepId, edges).some(pred => successors(pred, edges).length > 1)
    || successors(stepId, edges).length > 1
    || predecessors(stepId, edges).length > 1
}

/**
 * Run order for a workflow graph.
 * Connected steps follow their links. A cycle, or a step with no links, keeps its array position at the end.
 * With no links at all, the array order is the run order.
 */
export function orderByEdges<T extends GraphStep>(steps: T[], edges: GraphLink[]): T[] {
  if (steps.length < 2 || edges.length === 0) return steps

  const ids = new Set(steps.map(step => step.id))
  const incoming = new Map(steps.map(step => [step.id, 0]))
  const outgoing = new Map<string, string[]>(steps.map(step => [step.id, []]))
  const connected = new Set<string>()

  for (const edge of edges) {
    if (!ids.has(edge.source) || !ids.has(edge.target) || edge.source === edge.target) continue
    incoming.set(edge.target, (incoming.get(edge.target) || 0) + 1)
    outgoing.get(edge.source)!.push(edge.target)
    connected.add(edge.source)
    connected.add(edge.target)
  }

  if (connected.size === 0) return steps

  const queue = steps
    .filter(step => connected.has(step.id) && incoming.get(step.id) === 0)
    .map(step => step.id)
  const ordered: string[] = []
  const indegree = new Map(incoming)

  while (queue.length) {
    const id = queue.shift()!
    ordered.push(id)
    for (const next of outgoing.get(id) || []) {
      const left = (indegree.get(next) || 0) - 1
      indegree.set(next, left)
      if (left === 0) queue.push(next)
    }
  }

  for (const step of steps) {
    if (connected.has(step.id) && !ordered.includes(step.id)) ordered.push(step.id)
  }
  for (const step of steps) {
    if (!connected.has(step.id)) ordered.push(step.id)
  }

  const byId = new Map(steps.map(step => [step.id, step]))
  return ordered.map(id => byId.get(id)!)
}
