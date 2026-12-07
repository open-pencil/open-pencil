import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { ALL_TOOLS, setImageGenerationProvider } from '@open-pencil/core/tools'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createDeferred } from '@open-pencil/std/async'
import { expectDefined } from '@open-pencil/test-support/assert'

import {
  imageGenerationProvider,
  refreshImageGenerationProvider
} from '@/app/ai/generation/chatgpt-image'
import { serializeChatGPTCredential } from '@/app/ai/providers/chatgpt/credential'
import { CHATGPT_CODEX_BASE_URL } from '@/app/ai/providers/chatgpt/fetch'

import { credential } from '#tests/helpers/ai/chatgpt'

const OPENAI = { id: 'c-openai', providerID: 'openai' as const }
const CHATGPT = { id: 'c-chatgpt', providerID: 'chatgpt' as const }
const NOT_SET_UP = expect.stringContaining('not set up')

afterEach(() => setImageGenerationProvider(null))

/** What `generate_image_with_chatgpt` answers for a new layer, which no refusal of the arguments stops. */
async function answer(): Promise<unknown> {
  const tool = expectDefined(
    ALL_TOOLS.find((def) => def.name === 'generate_image_with_chatgpt'),
    'generate_image_with_chatgpt'
  )
  return tool.execute(new FigmaAPI(new SceneGraph()), { prompt: 'A lighthouse' })
}

/** Answers every request with a failure, and records what was asked for. */
function failingBackend(): string[] {
  const asked: string[] = []
  globalThis.fetch = Object.assign(
    async (input: RequestInfo | URL) => {
      asked.push(String(input))
      return new Response(null, { status: 500 })
    },
    { preconnect: () => undefined }
  )
  return asked
}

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

  test("refresh points generate_image_with_chatgpt at the Design model's sign-in", async () => {
    await refreshImageGenerationProvider(null)
    expect(await answer()).toEqual({ error: NOT_SET_UP })

    // A set provider reaches the backend; this one answers with a failure.
    const original = globalThis.fetch
    const asked = failingBackend()
    try {
      await refreshImageGenerationProvider(CHATGPT, async () =>
        serializeChatGPTCredential(credential())
      )
      expect(await answer()).toEqual({ error: 'The image could not be generated.' })
      expect(asked).toEqual([`${CHATGPT_CODEX_BASE_URL}/images/generations`])
    } finally {
      globalThis.fetch = original
    }
  })

  test('a later change wins over a refresh that started earlier', async () => {
    const slow = createDeferred<string | null>()
    const earlier = refreshImageGenerationProvider(CHATGPT, () => slow.promise)
    // The person switched the Design model away from ChatGPT meanwhile.
    await refreshImageGenerationProvider(null)
    slow.resolve(serializeChatGPTCredential(credential()))
    await earlier

    expect(await answer()).toEqual({ error: NOT_SET_UP })
  })

  test("clears the previous connection's sign-in while another connection's is read", async () => {
    const original = globalThis.fetch
    const asked = failingBackend()
    try {
      await refreshImageGenerationProvider(CHATGPT, async () =>
        serializeChatGPTCredential(credential())
      )
      // Set: a call reaches the backend.
      expect(await answer()).toEqual({ error: 'The image could not be generated.' })

      const slow = createDeferred<string | null>()
      const next = refreshImageGenerationProvider({ ...CHATGPT, id: 'c-other' }, () => slow.promise)
      // A call now must not spend the previous account's plan.
      expect(await answer()).toEqual({ error: NOT_SET_UP })

      slow.resolve(null)
      await next
      expect(await answer()).toEqual({ error: NOT_SET_UP })
      expect(asked).toHaveLength(1)
    } finally {
      globalThis.fetch = original
    }
  })

  test('leaves the tool without a provider when the sign-in cannot be read', async () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => undefined)
    let warnings: number
    try {
      await refreshImageGenerationProvider(CHATGPT, async () => {
        throw new Error('System credential operation failed')
      })
      warnings = warn.mock.calls.length
    } finally {
      warn.mockRestore()
    }

    expect(warnings).toBe(1)
    expect(await answer()).toEqual({ error: NOT_SET_UP })
  })
})
