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
