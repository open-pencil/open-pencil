import { describe, expect, test } from 'bun:test'

import { encode, fromUint8Array, toUint8Array } from 'js-base64'
import * as v from 'valibot'

import { GenerationRefusedError } from '@open-pencil/core/tools'
import { imageDataURL } from '@open-pencil/scene-graph/images'
import { createDeferred } from '@open-pencil/std/async'
import { isDeadline } from '@open-pencil/std/timing'

import { serializeChatGPTCredential } from '@/app/ai/providers/chatgpt/credential'
import { CHATGPT_CODEX_BASE_URL, ChatGPTSignInExpiredError } from '@/app/ai/providers/chatgpt/fetch'
import { chatGPTImageGeneration } from '@/app/ai/providers/chatgpt/images'
import { CHATGPT_TOKEN_URL } from '@/app/ai/providers/chatgpt/oauth'
import type { FetchFunction } from '@/app/http/types'

import {
  accessToken,
  chatGPTBackend as backend,
  credential,
  tokenResponse,
  type ChatGPTSent
} from '#tests/helpers/ai/chatgpt'

const PNG = toUint8Array(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
)
const GENERATIONS = `${CHATGPT_CODEX_BASE_URL}/images/generations`
const EDITS = `${CHATGPT_CODEX_BASE_URL}/images/edits`
const REQUEST = {
  prompt: 'A lighthouse\nAspect ratio: 16:9, landscape (horizontal) canvas.',
  background: 'auto' as const,
  references: []
}
const REFERENCE = { data: PNG, mediaType: 'image/png' as const }

const requestBodySchema = v.looseObject({
  model: v.string(),
  prompt: v.string(),
  background: v.string(),
  quality: v.string(),
  size: v.string(),
  images: v.optional(v.array(v.looseObject({ image_url: v.string() })))
})

/** What Codex CLI asks for, around the prompt and the references. */
const CODEX_FIELDS = { model: 'gpt-image-2', quality: 'auto', size: 'auto' }

/** What a sent request asked for, or null for a body that does not read. */
function bodyOf(sent: ChatGPTSent | undefined) {
  if (!sent) return null
  const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), requestBodySchema), sent.body)
  return parsed.success ? parsed.output : null
}

/** The message the provider refused with; anything else is thrown on. */
async function refusal(promise: Promise<unknown>): Promise<string> {
  try {
    await promise
  } catch (error) {
    if (error instanceof GenerationRefusedError) return error.message
    throw error
  }
  throw new Error('Expected the provider to refuse')
}

/** The failure the provider threw, which must not be a refusal. */
async function failure(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise
  } catch (error) {
    expect(error).toBeInstanceOf(Error)
    expect(error).not.toBeInstanceOf(GenerationRefusedError)
    return error as Error
  }
  throw new Error('Expected the provider to fail')
}

const answers = (make: () => Response) => backend(() => make())

describe('ChatGPT image generation', () => {
  test('sends the prompt to generations and returns the picture', async () => {
    const { sent, fetchImpl } = answers(() =>
      Response.json({ data: [{ b64_json: fromUint8Array(PNG), generation_id: 'gen-1' }] })
    )

    const picture = await chatGPTImageGeneration(credential(), { fetch: fetchImpl }).generate(
      REQUEST
    )

    expect(picture).toEqual(PNG)
    expect(sent).toHaveLength(1)
    expect(sent[0]?.url).toBe(GENERATIONS)
    expect(bodyOf(sent[0])).toEqual({
      ...CODEX_FIELDS,
      prompt: REQUEST.prompt,
      background: 'auto'
    })
    expect(sent[0]?.headers.get('authorization')).toBe('Bearer access-1')
    expect(sent[0]?.headers.get('chatgpt-account-id')).toBe('acct-1')
    expect(sent[0]?.headers.get('content-type')).toBe('application/json')
    expect(sent[0]?.init?.signal).toBeInstanceOf(AbortSignal)
  })

  test('sends the references as data URLs to edits', async () => {
    const { sent, fetchImpl } = answers(() =>
      Response.json({ data: [{ b64_json: fromUint8Array(PNG) }] })
    )

    await chatGPTImageGeneration(credential(), { fetch: fetchImpl }).generate({
      ...REQUEST,
      references: [REFERENCE, REFERENCE]
    })

    expect(sent[0]?.url).toBe(EDITS)
    expect(bodyOf(sent[0])).toEqual({
      ...CODEX_FIELDS,
      prompt: REQUEST.prompt,
      background: 'auto',
      images: [{ image_url: imageDataURL(PNG) }, { image_url: imageDataURL(PNG) }]
    })
  })

  test('follows no redirect, so the sign-in reaches the backend only', async () => {
    const { sent, fetchImpl } = answers(
      () =>
        new Response(null, { status: 302, headers: { location: 'https://example.org/elsewhere' } })
    )

    await expect(
      chatGPTImageGeneration(credential(), { fetch: fetchImpl }).generate(REQUEST)
    ).rejects.toThrow('HTTP 302')

    expect(sent).toHaveLength(1)
    expect(sent[0]?.url).toBe(GENERATIONS)
    expect(sent[0]?.init?.redirect).toBe('manual')
  })

  test('refuses the Free plan without a request', async () => {
    const { sent, fetchImpl } = answers(() => {
      throw new Error('The Free plan must not reach the backend')
    })

    const provider = chatGPTImageGeneration(credential({ plan: 'free' }), { fetch: fetchImpl })
    const message = await refusal(provider.generate(REQUEST))

    expect(message).toMatch(/paid ChatGPT plan/)
    expect(sent).toHaveLength(0)
  })

  test('reads the plan the stored sign-in carries when the picture is asked for', async () => {
    // Built while the person was on Plus; they moved to Free since.
    const downgraded = answers(() => {
      throw new Error('A Free plan must not reach the backend')
    })
    const storedFree = {
      load: async () => serializeChatGPTCredential(credential({ plan: 'free' })),
      save: async () => undefined
    }
    await expect(
      refusal(
        chatGPTImageGeneration(credential(), {
          fetch: downgraded.fetchImpl,
          store: storedFree
        }).generate(REQUEST)
      )
    ).resolves.toMatch(/paid ChatGPT plan/)
    expect(downgraded.sent).toHaveLength(0)

    // Built while the person was on Free; they upgraded to Plus since, without a new sign-in.
    const upgraded = answers(() => Response.json({ data: [{ b64_json: fromUint8Array(PNG) }] }))
    const storedPlus = {
      load: async () => serializeChatGPTCredential(credential()),
      save: async () => undefined
    }
    const picture = await chatGPTImageGeneration(credential({ plan: 'free' }), {
      fetch: upgraded.fetchImpl,
      store: storedPlus
    }).generate(REQUEST)

    expect(upgraded.sent.map((sent) => sent.url)).toEqual([GENERATIONS])
    expect(picture).toEqual(PNG)
  })

  test("passes the backend's reason on, and names the status when it says nothing", async () => {
    const forbidden = answers(() =>
      Response.json(
        { error: { message: 'Your organization does not support image generation.' } },
        { status: 403 }
      )
    )
    const limited = answers(() =>
      Response.json({ error: { type: 'rate_limited' } }, { status: 429 })
    )

    const refuse = (fetchImpl: FetchFunction) =>
      refusal(chatGPTImageGeneration(credential(), { fetch: fetchImpl }).generate(REQUEST))
    expect(await refuse(forbidden.fetchImpl)).toBe(
      'Your organization does not support image generation.'
    )
    expect(await refuse(limited.fetchImpl)).toBe('Image generation was refused (HTTP 429)')
  })

  test('refuses with the sign-in message when the sign-in can no longer be refreshed', async () => {
    const fetchImpl: FetchFunction = async (input) =>
      // The body auth.openai.com sends for an unknown refresh token.
      String(input) === CHATGPT_TOKEN_URL
        ? Response.json(
            { error: { type: 'invalid_request_error', code: 'invalid_refresh_token' } },
            { status: 401 }
          )
        : new Response(null, { status: 500 })

    const expired = credential({ expires: Date.now() - 1_000 })
    const message = await refusal(
      chatGPTImageGeneration(expired, { fetch: fetchImpl }).generate(REQUEST)
    )

    expect(message).toBe('The ChatGPT sign-in has expired. Sign in again from AI settings.')

    // The signed fetch throws the same error itself when a refresh is refused.
    const thrown = backend(() => {
      throw new ChatGPTSignInExpiredError()
    })
    expect(
      await refusal(chatGPTImageGeneration(expired, { fetch: thrown.fetchImpl }).generate(REQUEST))
    ).toBe('The ChatGPT sign-in has expired. Sign in again from AI settings.')
  })

  test('fails, without a refusal, on a broken backend, a timeout, or no picture', async () => {
    const timeout = new DOMException('signal timed out', 'TimeoutError')
    const cases: Array<{ answer: () => Response; message: string }> = [
      {
        answer: () => new Response(null, { status: 500 }),
        message: 'Image generation failed (HTTP 500)'
      },
      { answer: () => Response.json({ data: [] }), message: 'The image backend returned no image' },
      {
        answer: () => Response.json({ data: [{ b64_json: encode('not a picture') }] }),
        message: 'The image backend returned no PNG'
      }
    ]
    for (const { answer, message } of cases) {
      const { fetchImpl } = answers(answer)
      expect(
        (
          await failure(
            chatGPTImageGeneration(credential(), { fetch: fetchImpl }).generate(REQUEST)
          )
        ).message
      ).toBe(message)
    }

    const { fetchImpl } = backend(() => {
      throw timeout
    })
    expect(
      await failure(chatGPTImageGeneration(credential(), { fetch: fetchImpl }).generate(REQUEST))
    ).toBe(timeout)
  })

  test('the deadline covers reading the sign-in and a refresh before the request', async () => {
    // A credential store that never answers.
    const unread = await failure(
      chatGPTImageGeneration(credential(), {
        deadlineMs: 20,
        store: { load: () => createDeferred<string | null>().promise, save: async () => undefined }
      }).generate(REQUEST)
    )
    expect(isDeadline(unread)).toBe(true)

    // A refresh that outlasts the deadline is left to finish, and to keep the tokens it gets.
    const token = createDeferred<Response>()
    const saved = createDeferred<undefined>()
    const late = await failure(
      chatGPTImageGeneration(credential({ expires: Date.now() - 1_000 }), {
        deadlineMs: 20,
        fetch: () => token.promise,
        store: {
          load: async () => null,
          save: async () => {
            saved.resolve(undefined)
          }
        }
      }).generate(REQUEST)
    )
    expect(isDeadline(late)).toBe(true)

    token.resolve(
      tokenResponse({
        access_token: accessToken,
        refresh_token: 'refresh-2',
        expires_in: 3600
      })
    )
    await saved.promise
  })

  test('saves a sign-in the request refreshed', async () => {
    const { refreshes, fetchImpl } = answers(() =>
      Response.json({ data: [{ b64_json: fromUint8Array(PNG) }] })
    )
    const saved: string[] = []

    await chatGPTImageGeneration(credential({ expires: Date.now() + 1_000 }), {
      fetch: fetchImpl,
      store: {
        load: async () => null,
        save: async (value) => {
          saved.push(value)
        }
      }
    }).generate(REQUEST)

    expect(refreshes).toEqual(['refresh-1'])
    expect(saved).toEqual([expect.stringContaining('"refresh":"refresh-2"')])
  })
})
