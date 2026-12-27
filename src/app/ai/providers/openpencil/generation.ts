import type { CloudServicesClient } from '@open-pencil/cloud/client'
import type {
  AspectRatio,
  ImageModel,
  ServiceCatalog,
  ServiceErrorCode
} from '@open-pencil/cloud/contract'
import {
  GenerationRefusedError,
  type ImageGenerator,
  type VectorGenerator
} from '@open-pencil/core/tools'

import type { AIModelConnection } from '@/app/ai/models/types'
import { cloudAIClient } from '@/app/cloud/integration'

import { cloudServiceErrorCode } from './failure'
import { OPENPENCIL_AI_PROVIDER } from './provider'

type GenerationClient = (
  workspaceId: string
) => Pick<CloudServicesClient, 'catalog' | 'generateImage' | 'generateVector'> | null

/** What the model is told when the service refuses a generation, so it can tell the person. */
const REFUSALS: Partial<Record<ServiceErrorCode, string>> = {
  invalid_request: 'The prompt was refused. Rephrase it, or ask the user what they want instead.',
  insufficient_credits:
    'The workspace is out of OpenPencil credits, so generating fails until they renew or more are added.',
  rate_limited: 'Too many requests at once. Try again shortly.',
  capability_unavailable: "This Cloud's services no longer offer this kind of generation."
}

/**
 * The resolution and quality an image is drawn at: 1K at the provider's own quality, about a
 * screen's width, when the model offers it, else the first option its pricing lists.
 */
function imageOption({ pricing }: ImageModel) {
  const options = pricing.kind === 'fixed' ? pricing.prices : pricing.holds
  const { resolution, quality } =
    options.find((option) => option.resolution === '1K' && option.quality === 'auto') ?? options[0]
  return { resolution, quality }
}

/** `requested` as the model lists it; the tools ask only for ratios the generator offers. */
function offered(ratios: readonly AspectRatio[], requested: string): AspectRatio {
  const ratio = ratios.find((candidate) => candidate === requested)
  if (!ratio) throw new Error(`The model does not offer the aspect ratio ${requested}`)
  return ratio
}

async function refusing<T>(generation: Promise<T>): Promise<T> {
  try {
    return await generation
  } catch (error) {
    const code = cloudServiceErrorCode(error)
    const refusal = code ? REFUSALS[code] : undefined
    throw refusal ? new GenerationRefusedError(refusal) : error
  }
}

/**
 * Image and vector generation on Cloud's services, with each catalog's default model, charged to
 * the workspace that pays for the Design model. Each is offered only when the catalog lists it,
 * and neither when the catalog cannot be read: unlike search, a generation needs the model and
 * aspect ratios only the catalog names. Other providers have no Cloud generation.
 */
export async function cloudGenerators(
  connection: Pick<AIModelConnection, 'providerID' | 'cloudWorkspaceId'>,
  client: GenerationClient = cloudAIClient
): Promise<{ image: ImageGenerator | null; vector: VectorGenerator | null }> {
  const none = { image: null, vector: null }
  if (connection.providerID !== OPENPENCIL_AI_PROVIDER) return none
  const services = client(connection.cloudWorkspaceId ?? '')
  if (!services) return none
  let catalog: ServiceCatalog
  try {
    catalog = await services.catalog()
  } catch (error) {
    console.warn('Could not read the OpenPencil services catalog', error)
    return none
  }
  const imageModel = catalog.images?.models.find(
    (model) => model.id === catalog.images?.defaultModelID
  )
  const vectorModel = catalog.vectors?.models.find(
    (model) => model.id === catalog.vectors?.defaultModelID
  )
  return {
    image: imageModel
      ? {
          aspectRatios: imageModel.aspectRatios,
          async generate({ prompt, aspectRatio }) {
            const request = {
              model: imageModel.id,
              prompt,
              aspectRatio: offered(imageModel.aspectRatios, aspectRatio),
              ...imageOption(imageModel)
            }
            return (await refusing(services.generateImage(request))).bytes
          }
        }
      : null,
    vector: vectorModel
      ? {
          aspectRatios: vectorModel.aspectRatios,
          generate: async ({ prompt, aspectRatio }) =>
            refusing(
              services.generateVector({
                model: vectorModel.id,
                prompt,
                aspectRatio: offered(vectorModel.aspectRatios, aspectRatio)
              })
            )
        }
      : null
  }
}
