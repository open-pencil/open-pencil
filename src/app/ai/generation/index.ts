import {
  setImageGenerator,
  setVectorGenerator,
  type ImageGenerator,
  type VectorGenerator
} from '@open-pencil/core/tools'

import { modelConnectionCredentialStore } from '@/app/ai/models/runtime'
import type { AIModelConnection } from '@/app/ai/models/types'
import { chatGPTImageGenerator, imageGenerationFetch } from '@/app/ai/providers/chatgpt/generation'
import { cloudGenerators } from '@/app/ai/providers/openpencil/generation'

import { trackGeneratorRefresh } from './settled'

type GeneratorConnection = Pick<AIModelConnection, 'id' | 'providerID' | 'cloudWorkspaceId'>

interface Generators {
  image: ImageGenerator | null
  vector: VectorGenerator | null
}

/** What the Design model's provider generates with; nothing for a provider without generation. */
export async function generatorsFor(connection: GeneratorConnection): Promise<Generators> {
  if (connection.providerID === 'chatgpt') {
    const store = modelConnectionCredentialStore(connection.id)
    return { image: chatGPTImageGenerator(store, { fetch: imageGenerationFetch() }), vector: null }
  }
  return cloudGenerators(connection)
}

let refresh = 0

/**
 * Points `generate_image` and `generate_vector` at what the Design model's provider generates
 * with: Cloud's services when its catalog offers them, the person's ChatGPT plan for images, and
 * otherwise nothing, for the built-in chat and for agents reaching OpenPencil's tools alike.
 */
export function refreshGenerators(connection: GeneratorConnection | null): Promise<void> {
  return trackGeneratorRefresh(installGenerators(connection))
}

async function installGenerators(connection: GeneratorConnection | null): Promise<void> {
  const current = ++refresh
  // Until the new provider is read, nothing generates, so no call is charged to the old one.
  setImageGenerator(null)
  setVectorGenerator(null)
  const generators = connection ? await generatorsFor(connection) : null
  // A later change may have finished first; its generators stand.
  if (current !== refresh) return
  setImageGenerator(generators?.image ?? null)
  setVectorGenerator(generators?.vector ?? null)
}
