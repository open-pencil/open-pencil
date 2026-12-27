import { CloudAPIError, type CloudFetch } from '@open-pencil/cloud/client'

import { EmbedUnavailableError } from './source'

/**
 * An embed never asks with the visitor's account: it shows what anyone with the link may see, so
 * the page around it learns nothing about who is looking and can make no request as them.
 */
export const guestFetch: CloudFetch = (input, init) =>
  fetch(input, { ...init, credentials: 'omit' })

/** A link the server won't open: refused, gone, or, as 400, malformed, such as a secret cut short. */
const UNAVAILABLE_STATUSES = new Set([400, 401, 403, 404, 410])

/** The request's answer, with a refusal read as the document being unavailable. */
export async function unlessUnavailable<T>(request: Promise<T>): Promise<T> {
  try {
    return await request
  } catch (error) {
    if (error instanceof CloudAPIError && UNAVAILABLE_STATUSES.has(error.status)) {
      throw new EmbedUnavailableError({ cause: error })
    }
    throw error
  }
}
