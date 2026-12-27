import { describe, expect, test } from 'bun:test'

import { CloudServiceError, type GeneratedImage } from '@open-pencil/cloud/client'
import type {
  ImageRequestInput,
  ServiceCatalog,
  VectorRequestInput
} from '@open-pencil/cloud/contract'
import { GenerationRefusedError } from '@open-pencil/core/tools'

import { cloudGenerators } from '@/app/ai/providers/openpencil/generation'

const catalog: ServiceCatalog = { models: [], defaultModelID: 'model' }
const offered: ServiceCatalog = {
  ...catalog,
  images: {
    models: [
      {
        id: 'images/other',
        label: 'Other',
        aspectRatios: ['1:1'],
        pricing: {
          kind: 'fixed',
          prices: [{ resolution: '1K', quality: 'auto', creditsPerRequest: 50 }]
        }
      },
      {
        id: 'images/default',
        label: 'Default',
        aspectRatios: ['1:1', '16:9'],
        pricing: {
          kind: 'fixed',
          prices: [
            { resolution: '2K', quality: 'auto', creditsPerRequest: 150 },
            { resolution: '1K', quality: 'auto', creditsPerRequest: 96 }
          ]
        }
      }
    ],
    defaultModelID: 'images/default'
  },
  vectors: {
    models: [
      {
        id: 'vectors/default',
        label: 'Default',
        aspectRatios: ['1:1', '4:3'],
        pricing: { kind: 'fixed', creditsPerRequest: 100 }
      }
    ],
    defaultModelID: 'vectors/default'
  }
}
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47])

/** A Home server whose service lists `listed` and generates as `generate` answers. */
function services(
  listed: ServiceCatalog | Error,
  generate: { image?: () => Promise<GeneratedImage>; vector?: () => Promise<string> } = {}
) {
  const workspaces: string[] = []
  const requests: (ImageRequestInput | VectorRequestInput)[] = []
  const client = (workspaceId: string) => {
    workspaces.push(workspaceId)
    return {
      catalog: async () => {
        if (listed instanceof Error) throw listed
        return listed
      },
      async generateImage(input: ImageRequestInput) {
        requests.push(input)
        return generate.image ? generate.image() : { bytes: PNG, mediaType: 'image/png' as const }
      },
      async generateVector(input: VectorRequestInput) {
        requests.push(input)
        return generate.vector ? generate.vector() : '<svg/>'
      }
    }
  }
  return { client, workspaces, requests }
}

const cloud = { providerID: 'openpencil' as const, cloudWorkspaceId: 'workspace-1' }

describe('Cloud generation', () => {
  test("generates with each catalog's default model, through the Design model's workspace", async () => {
    const home = services(offered)
    const { image, vector } = await cloudGenerators(cloud, home.client)
    expect(image?.aspectRatios).toEqual(['1:1', '16:9'])
    expect(vector?.aspectRatios).toEqual(['1:1', '4:3'])
    expect(await image?.generate({ prompt: 'a crane', aspectRatio: '16:9' })).toEqual(PNG)
    expect(await vector?.generate({ prompt: 'a crane', aspectRatio: '4:3' })).toBe('<svg/>')
    expect(home.requests).toEqual([
      {
        model: 'images/default',
        prompt: 'a crane',
        aspectRatio: '16:9',
        resolution: '1K',
        quality: 'auto'
      },
      { model: 'vectors/default', prompt: 'a crane', aspectRatio: '4:3' }
    ])
    expect(home.workspaces).toEqual(['workspace-1'])
  })

  test('offers only what the catalog lists, and nothing when it cannot be read', async () => {
    expect(await cloudGenerators(cloud, services(catalog).client)).toEqual({
      image: null,
      vector: null
    })
    const imagesOnly = { ...offered, vectors: undefined }
    expect((await cloudGenerators(cloud, services(imagesOnly).client)).vector).toBeNull()
    expect(await cloudGenerators(cloud, services(new Error('offline')).client)).toEqual({
      image: null,
      vector: null
    })
  })

  test('turns refusals the person can act on into messages for the model', async () => {
    const { image, vector } = await cloudGenerators(
      cloud,
      services(offered, {
        image: async () => {
          throw new CloudServiceError(402, 'insufficient_credits')
        },
        vector: async () => {
          throw new CloudServiceError(400, 'invalid_request')
        }
      }).client
    )
    const credits = await image
      ?.generate({ prompt: 'a crane', aspectRatio: '1:1' })
      .catch((error: unknown) => error)
    expect(credits).toBeInstanceOf(GenerationRefusedError)
    expect(credits).toMatchObject({ message: expect.stringContaining('out of OpenPencil credits') })
    const prompt = await vector
      ?.generate({ prompt: 'a crane', aspectRatio: '1:1' })
      .catch((error: unknown) => error)
    expect(prompt).toMatchObject({ message: expect.stringContaining('The prompt was refused') })
  })

  test('passes other failures on as they are', async () => {
    const failure = new CloudServiceError(502)
    const { image } = await cloudGenerators(
      cloud,
      services(offered, {
        image: async () => {
          throw failure
        }
      }).client
    )
    expect(
      await image?.generate({ prompt: 'a', aspectRatio: '1:1' }).catch((e: unknown) => e)
    ).toBe(failure)
  })

  test('has no Cloud generation for other providers or without a workspace', async () => {
    const home = services(offered)
    expect(await cloudGenerators({ providerID: 'openrouter' }, home.client)).toEqual({
      image: null,
      vector: null
    })
    expect(home.workspaces).toEqual([])
    expect(await cloudGenerators(cloud, () => null)).toEqual({ image: null, vector: null })
  })
})
