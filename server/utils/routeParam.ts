import type { H3Event } from 'h3'
import { getRouterParam } from 'h3'

// Route params arrive still encoded, so a space stays as %20 and the file lookup misses.
export function readParam(event: H3Event, name: string) {
  const raw = getRouterParam(event, name)
  if (raw == null) return raw
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}
