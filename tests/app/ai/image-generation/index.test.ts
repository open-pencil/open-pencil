import { afterEach, describe, expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { ALL_TOOLS, setImageGenerationProvider } from '@open-pencil/core/tools'
import { SceneGraph } from '@open-pencil/scene-graph'

import { imageGenerationProvider, refreshImageGenerationProvider } from '@/app/ai/image-generation'
import { serializeChatGPTCredential } from '@/app/ai/providers/chatgpt/credential'

import { credential } from '#tests/helpers/ai/chatgpt'

const OPENAI = { id: 'c-openai', providerID: 'openai' as const }
const CHATGPT = { id: 'c-chatgpt', providerID: 'chatgpt' as const }

afterEach(() => setImageGenerationProvider(null))

describe('image generation provider', () => {
  test('is nowhere when the Design model is not a ChatGPT model', async () => {
    const readCredential = () => {
      throw new Error('A credential must not be read for another provider')
    }
    expect(await imageGenerationProvider(OPENAI, readCredential)).toBeNull()
  })

  test('is nowhere when the connection has no sign-in', async () => {
    expect(await imageGenerationProvider(CHATGPT, async () => null)).toBeNull()
    expect(await imageGenerationProvider(CHATGPT, async () => 'not a sign-in')).toBeNull()
  })

  test("generates through the connection's sign-in otherwise", async () => {
    const provider = await imageGenerationProvider(CHATGPT, async () =>
      serializeChatGPTCredential(credential())
    )
    expect(typeof provider?.generate).toBe('function')
  })

  test("refresh points generate_image at the Design model's sign-in", async () => {
    const tool = ALL_TOOLS.find((def) => def.name === 'generate_image')
    if (!tool) throw new Error('No generate_image tool')
    const figma = new FigmaAPI(new SceneGraph())

    await refreshImageGenerationProvider(null)
    expect(await tool.execute(figma, { prompt: 'A lighthouse' })).toEqual({
      error: expect.stringContaining('not set up')
    })

    // A set provider reaches the backend; this one answers with a failure.
    const original = globalThis.fetch
    globalThis.fetch = Object.assign(async () => new Response(null, { status: 500 }), {
      preconnect: () => undefined
    })
    try {
      await refreshImageGenerationProvider(CHATGPT, async () =>
        serializeChatGPTCredential(credential())
      )
      expect(await tool.execute(figma, { prompt: 'A lighthouse' })).toEqual({
        error: 'The image could not be generated.'
      })
    } finally {
      globalThis.fetch = original
    }
  })
})
