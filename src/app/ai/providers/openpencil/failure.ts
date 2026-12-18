import { APICallError } from 'ai'
import * as v from 'valibot'

import {
  serviceErrorCodeSchema,
  serviceErrorSchema,
  type ServiceErrorCode
} from '@open-pencil/cloud/contract'

const errorBodySchema = v.pipe(v.string(), v.parseJson(), serviceErrorSchema)

/**
 * Cloud's AI service refusing a request because the workspace has no credits left, with when its
 * allowance renews if the service says. `null` for anything else, such as an upstream's own 402
 * the service passed through, which is the service's provider account, not the workspace.
 */
export function cloudCreditRefusal(error: unknown): { resetsAt: string | null } | null {
  if (!APICallError.isInstance(error) || error.responseBody === undefined) return null
  const parsed = v.safeParse(errorBodySchema, error.responseBody)
  if (!parsed.success || parsed.output.error.code !== 'insufficient_credits') return null
  return { resetsAt: parsed.output.error.resetsAt ?? null }
}

// Read by shape: the build without Cloud bundles none of the client, `CloudServiceError` included.
const serviceRefusalSchema = v.object({
  name: v.literal('CloudServiceError'),
  code: serviceErrorCodeSchema
})

/** The code Cloud's services refused a request with, or `null` for any other failure. */
export function cloudServiceErrorCode(error: unknown): ServiceErrorCode | null {
  const refused = v.safeParse(serviceRefusalSchema, error)
  return refused.success ? refused.output.code : null
}
