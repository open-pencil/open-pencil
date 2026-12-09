import { safeDestr } from 'destr'
import * as v from 'valibot'

import { photoRequestSchema, type PhotoRequest } from './schema'

const requestsSchema = v.union([v.array(photoRequestSchema), photoRequestSchema])

export function parsePhotoRequests(value: unknown): PhotoRequest[] | { error: string } {
  let parsed: unknown
  try {
    // Throws on `__proto__` and similar keys rather than dropping them.
    parsed = safeDestr(String(value))
  } catch {
    return { error: 'Invalid JSON in requests' }
  }

  const checked = v.safeParse(requestsSchema, parsed)
  if (!checked.success) {
    return { error: `Invalid requests: ${v.summarize(checked.issues)}` }
  }
  const requests = Array.isArray(checked.output) ? checked.output : [checked.output]
  if (requests.length === 0) return { error: 'Empty requests array' }
  return requests
}
