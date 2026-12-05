import { setImageGenerator, setVectorGenerator } from '@open-pencil/core/tools'

import type { AIModelConnection } from '@/app/ai/models/types'
import { cloudGenerators } from '@/app/ai/providers/openpencil/generation'

let refresh = 0

/**
 * Points `generate_image` and `generate_vector` at Cloud's services when the Design model runs
 * there and its catalog offers them, for the built-in chat and for agents reaching OpenPencil's
 * tools alike; otherwise at nothing. There is no key of one's own for them yet.
 */
export async function refreshGenerators(
  connection: Pick<AIModelConnection, 'providerID' | 'cloudWorkspaceId'> | null
): Promise<void> {
  const current = ++refresh
  // Until the new catalog is read, nothing generates, so no call is charged to the old workspace.
  setImageGenerator(null)
  setVectorGenerator(null)
  const generators = connection ? await cloudGenerators(connection) : null
  // A later change may have finished first; its generators stand.
  if (current !== refresh) return
  setImageGenerator(generators?.image ?? null)
  setVectorGenerator(generators?.vector ?? null)
}
