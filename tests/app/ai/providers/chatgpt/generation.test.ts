import { describe, expect, test } from 'bun:test'

import { encode, fromUint8Array, toUint8Array } from 'js-base64'
import * as v from 'valibot'

import { GenerationRefusedError, type ImageGenerationRequest } from '@open-pencil/core/tools'
import { imageDataURL } from '@open-pencil/scene-graph/images'
import { createDeferred } from '@open-pencil/std/async'
import { isDeadline } from '@open-pencil/std/timing'

import {
  serializeChatGPTCredential,
  type ChatGPTCredential
} from '@/app/ai/providers/chatgpt/credential'
import { CHATGPT_CODEX_BASE_URL, ChatGPTSignInExpiredError } from '@/app/ai/providers/chatgpt/fetch'
import { chatGPTImageGenerator } from '@/app/ai/providers/chatgpt/generation'
import { CHATGPT_TOKEN_URL } from '@/app/ai/providers/chatgpt/oauth'
import type { ModelCredentialStore } from '@/app/ai/providers/types'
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
const REQUEST: ImageGenerationRequest = { prompt: 'A lighthouse', aspectRatio: '16:9' }
const SENT_PROMPT = 'A lighthouse\nAspect ratio: 16:9, landscape (horizontal) canvas.'
const SIGN_IN_EXPIRED = 'The ChatGPT sign-in has expired. Sign in again from AI settings.'

const requestBodySchema = v.looseObject({
  model: v.string(),
  prompt: v.string(),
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

/** A credential store holding `stored`, which keeps what a refresh saves. */
function storeOf(stored: ChatGPTCredential | null = credential()) {
  const saved: string[] = []
  const store: ModelCredentialStore = {
    load: async () => saved.at(-1) ?? (stored ? serializeChatGPTCredential(stored) : null),
    save: async (value) => {
      saved.push(value)
    }
  }
  return { store, saved }
}

/** A generator on a paid sign-in, talking to `fetchImpl`. */
function generator(fetchImpl: FetchFunction, stored: ChatGPTCredential | null = credential()) {
  return chatGPTImageGenerator(storeOf(stored).store, { fetch: fetchImpl })
}

/** The message the generator refused with; anything else is thrown on. */
async function refusal(promise: Promise<unknown>): Promise<string> {
  try {
    await promise
  } catch (error) {
    if (error instanceof GenerationRefusedError) return error.message
    throw error
  }
  throw new Error('Expected the generator to refuse')
}

/** The failure the generator threw, which must not be a refusal. */
async function failure(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise
  } catch (error) {
    expect(error).toBeInstanceOf(Error)
    expect(error).not.toBeInstanceOf(GenerationRefusedError)
    return error as Error
  }
  throw new Error('Expected the generator to fail')
}

const answers = (make: () => Response) => backend(() => make())
const picture = () => Response.json({ data: [{ b64_json: fromUint8Array(PNG) }] })

describe('ChatGPT image generator', () => {
  test('offers the ratios the backend draws in and five references', () => {
    const offered = generator(answers(picture).fetchImpl)
    expect(offered.aspectRatios).toEqual(['1:1', '3:2', '2:3', '4:3', '3:4', '16:9', '9:16'])
    expect(offered.maxReferences).toBe(5)
  })

  test('sends the prompt with its aspect line to generations and returns the picture', async () => {
    const { sent, fetchImpl } = answers(picture)

    expect(await generator(fetchImpl).generate(REQUEST)).toEqual(PNG)

    expect(sent).toHaveLength(1)
    expect(sent[0]?.url).toBe(GENERATIONS)
    expect(bodyOf(sent[0])).toEqual({ ...CODEX_FIELDS, prompt: SENT_PROMPT })
    expect(sent[0]?.headers.get('authorization')).toBe('Bearer access-1')
    expect(sent[0]?.headers.get('chatgpt-account-id')).toBe('acct-1')
    expect(sent[0]?.headers.get('content-type')).toBe('application/json')
    expect(sent[0]?.init?.signal).toBeInstanceOf(AbortSignal)
  })

  test('names a square or a portrait in the aspect line', async () => {
    const { sent, fetchImpl } = answers(picture)
    await generator(fetchImpl).generate({ prompt: 'A', aspectRatio: '1:1' })
    await generator(fetchImpl).generate({ prompt: 'A', aspectRatio: '2:3' })
    expect(sent.map((request) => bodyOf(request)?.prompt)).toEqual([
      'A\nAspect ratio: 1:1, square canvas.',
      'A\nAspect ratio: 2:3, portrait (vertical) canvas.'
    ])
  })

  test('sends the references as data URLs to edits', async () => {
    const { sent, fetchImpl } = answers(picture)

    await generator(fetchImpl).generate({ ...REQUEST, references: [PNG, PNG] })

    expect(sent[0]?.url).toBe(EDITS)
    expect(bodyOf(sent[0])).toEqual({
      ...CODEX_FIELDS,
      prompt: SENT_PROMPT,
      images: [{ image_url: imageDataURL(PNG) }, { image_url: imageDataURL(PNG) }]
    })
  })

  test('refuses references over 8 MB together without a request', async () => {
    const { sent, fetchImpl } = answers(picture)
    const heavy = new Uint8Array(5 * 1024 * 1024)

    expect(
      await refusal(generator(fetchImpl).generate({ ...REQUEST, references: [heavy, heavy] }))
    ).toMatch(/at most 8 MB/)
    expect(sent).toHaveLength(0)
  })

  test('follows no redirect, so the sign-in reaches the backend only', async () => {
    const { sent, fetchImpl } = answers(
      () =>
        new Response(null, { status: 302, headers: { location: 'https://example.org/elsewhere' } })
    )

    await expect(generator(fetchImpl).generate(REQUEST)).rejects.toThrow('HTTP 302')

    expect(sent).toHaveLength(1)
    expect(sent[0]?.url).toBe(GENERATIONS)
    expect(sent[0]?.init?.redirect).toBe('manual')
  })

  test('refuses the Free plan and a missing sign-in without a request', async () => {
    const { sent, fetchImpl } = answers(() => {
      throw new Error('The backend must not be reached')
    })

    expect(
      await refusal(generator(fetchImpl, credential({ plan: 'free' })).generate(REQUEST))
    ).toMatch(/paid ChatGPT plan/)
    expect(await refusal(generator(fetchImpl, null).generate(REQUEST))).toBe(SIGN_IN_EXPIRED)
    expect(sent).toHaveLength(0)
  })

  test('reads the sign-in for each picture, so a plan change counts at once', async () => {
    const { sent, fetchImpl } = answers(picture)
    let stored = credential({ plan: 'free' })
    const offered = chatGPTImageGenerator(
      { load: async () => serializeChatGPTCredential(stored), save: async () => undefined },
      { fetch: fetchImpl }
    )

    expect(await refusal(offered.generate(REQUEST))).toMatch(/paid ChatGPT plan/)
    stored = credential()
    expect(await offered.generate(REQUEST)).toEqual(PNG)
    expect(sent.map((request) => request.url)).toEqual([GENERATIONS])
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

    expect(await refusal(generator(forbidden.fetchImpl).generate(REQUEST))).toBe(
      'Your organization does not support image generation.'
    )
    expect(await refusal(generator(limited.fetchImpl).generate(REQUEST))).toBe(
      'Image generation was refused (HTTP 429)'
    )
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
    expect(await refusal(generator(fetchImpl, expired).generate(REQUEST))).toBe(SIGN_IN_EXPIRED)

    // The signed fetch throws the same error itself when a refresh is refused.
    const thrown = backend(() => {
      throw new ChatGPTSignInExpiredError()
    })
    expect(await refusal(generator(thrown.fetchImpl, expired).generate(REQUEST))).toBe(
      SIGN_IN_EXPIRED
    )
  })

  test('fails, without a refusal, on a broken backend, a timeout, or no picture', async () => {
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
      expect((await failure(generator(fetchImpl).generate(REQUEST))).message).toBe(message)
    }

    const timeout = new DOMException('signal timed out', 'TimeoutError')
    const { fetchImpl } = backend(() => {
      throw timeout
    })
    expect(await failure(generator(fetchImpl).generate(REQUEST))).toBe(timeout)
  })

  test('the deadline covers reading the sign-in and a refresh before the request', async () => {
    // A credential store that never answers.
    const unread = await failure(
      chatGPTImageGenerator(
        { load: () => createDeferred<string | null>().promise, save: async () => undefined },
        { deadlineMs: 20 }
      ).generate(REQUEST)
    )
    expect(isDeadline(unread)).toBe(true)

    // A refresh that outlasts the deadline is left to finish, and to keep the tokens it gets.
    const token = createDeferred<Response>()
    const saved = createDeferred<undefined>()
    const expired = serializeChatGPTCredential(credential({ expires: Date.now() - 1_000 }))
    try {
      const late = await failure(
        chatGPTImageGenerator(
          {
            load: async () => expired,
            save: async () => {
              saved.resolve(undefined)
            }
          },
          { deadlineMs: 20, fetch: () => token.promise }
        ).generate(REQUEST)
      )
      expect(isDeadline(late)).toBe(true)
    } finally {
      // The refresh outlives the call: let it finish, so it keeps its tokens and no later call
      // joins a refresh that never answers.
      token.resolve(
        tokenResponse({ access_token: accessToken, refresh_token: 'refresh-2', expires_in: 3600 })
      )
      await saved.promise
    }
  })

  test('saves a sign-in the request refreshed', async () => {
    const { refreshes, fetchImpl } = answers(picture)
    const { store, saved } = storeOf(credential({ expires: Date.now() + 1_000 }))

    await chatGPTImageGenerator(store, { fetch: fetchImpl }).generate(REQUEST)

    expect(refreshes).toEqual(['refresh-1'])
    expect(saved).toEqual([expect.stringContaining('"refresh":"refresh-2"')])
  })
})
