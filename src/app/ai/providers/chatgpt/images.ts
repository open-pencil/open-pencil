import { isValid, toUint8Array } from 'js-base64'
import * as v from 'valibot'

import { MAX_IMAGE_FETCH_BYTES } from '@open-pencil/core/figma-api'
import {
  GenerationRefusedError,
  type ImageGenerationProvider,
  type ImageGenerationRequest
} from '@open-pencil/core/tools'
import { imageDataURL, imageMimeType, imageSize } from '@open-pencil/scene-graph/images'
import { MINUTE_MS, withDeadline } from '@open-pencil/std/timing'

import type { ModelCredentialStore } from '@/app/ai/providers/types'
import type { FetchFunction } from '@/app/http/types'
import { isTauri } from '@/app/tauri/env'
import { createTauriFetch } from '@/app/tauri/http'

import { chatGPTFetch } from './adapter'
import { type ChatGPTCredential, parseChatGPTCredential } from './credential'
import { CHATGPT_CODEX_BASE_URL, ChatGPTSignInExpiredError } from './fetch'

/**
 * How long one generation may take, from reading the sign-in to the picture. The backend draws
 * for 12 to 48 seconds, and a queued one longer; past this the call fails, and is never retried,
 * since each one counts against the plan.
 */
export const IMAGE_GENERATION_DEADLINE_MS = 3 * MINUTE_MS

/**
 * The transport a generation uses: the proxy's 30 s read limit would cut a slow picture short,
 * and its answer is capped like any image fetch.
 */
export function imageGenerationFetch(): FetchFunction | undefined {
  return isTauri()
    ? createTauriFetch({
        readTimeoutMs: IMAGE_GENERATION_DEADLINE_MS,
        maxResponseBytes: MAX_IMAGE_FETCH_BYTES
      })
    : undefined
}

export interface ChatGPTImageGenerationOptions {
  /** Reads and keeps the stored credential, as a refresh of the sign-in needs. */
  store?: ModelCredentialStore
  fetch?: FetchFunction
  /** How long one generation may take; the default above, which no test waits for. */
  deadlineMs?: number
}

/** The plan that cannot generate; it is refused before the backend counts a request. */
export const FREE_PLAN = 'free'
const SIGN_IN_EXPIRED = new ChatGPTSignInExpiredError().message

const imageResponseSchema = v.looseObject({
  data: v.pipe(v.array(v.looseObject({ b64_json: v.string() })), v.minLength(1))
})
const refusalBodySchema = v.looseObject({
  error: v.optional(v.looseObject({ message: v.optional(v.string()) }))
})

/** The backend's own reason for a refusal, or its status when the body says nothing. */
async function refusalMessage(response: Response): Promise<string> {
  const body = await response.text().catch(() => '')
  const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), refusalBodySchema), body)
  const message = parsed.success ? parsed.output.error?.message : undefined
  return message ?? `Image generation was refused (HTTP ${response.status})`
}

/** The one picture the backend made, which it sends as Base64 inside JSON. */
async function pictureIn(response: Response): Promise<Uint8Array> {
  const parsed = v.safeParse(
    v.pipe(v.string(), v.parseJson(), imageResponseSchema),
    await response.text()
  )
  const encoded = parsed.success ? parsed.output.data[0]?.b64_json : undefined
  if (!encoded || !isValid(encoded)) throw new Error('The image backend returned no image')
  const data = toUint8Array(encoded)
  if (!imageSize(data) || imageMimeType(data) !== 'image/png') {
    throw new Error('The image backend returned no PNG')
  }
  return data
}

/**
 * Generates through the person's ChatGPT plan, with the Codex backend Codex CLI draws with: a
 * generation without references, an edit with them, each answered by one PNG.
 */
export function chatGPTImageGeneration(
  credential: ChatGPTCredential,
  options: ChatGPTImageGenerationOptions = {}
): ImageGenerationProvider {
  const signed = chatGPTFetch(credential, options.store, options.fetch)
  return {
    async generate(request: ImageGenerationRequest) {
      // One deadline covers reading the sign-in, a refresh of it before the request, and the
      // request itself. A refresh that has started goes on and keeps its tokens, as its old
      // refresh token is spent either way: the call fails at the deadline without waiting for it.
      return withDeadline(options.deadlineMs ?? IMAGE_GENERATION_DEADLINE_MS, async (signal) => {
        // The stored sign-in carries the plan in force: a refresh may have changed it since this
        // provider was built, as when the person upgraded without signing in again.
        const stored = options.store
          ? parseChatGPTCredential((await options.store.load()) ?? '')
          : null
        if ((stored?.plan ?? credential.plan) === FREE_PLAN) {
          throw new GenerationRefusedError(
            'ChatGPT image generation needs a paid ChatGPT plan (Plus, Pro, or Business).'
          )
        }
        const editing = request.references.length > 0
        let response: Response
        try {
          response = await signed(
            `${CHATGPT_CODEX_BASE_URL}/images/${editing ? 'edits' : 'generations'}`,
            {
              method: 'POST',
              // A redirect would carry the sign-in on to somewhere it was not meant for.
              redirect: 'manual',
              headers: { 'content-type': 'application/json' },
              // The backend reads the prompt, the background, and the references; it names the rest.
              body: JSON.stringify({
                model: 'gpt-image-2',
                prompt: request.prompt,
                background: request.background,
                quality: 'auto',
                size: 'auto',
                ...(editing && {
                  images: request.references.map((reference) => ({
                    image_url: imageDataURL(reference.data)
                  }))
                })
              }),
              signal
            }
          )
        } catch (error) {
          // The signed fetch throws this when the sign-in can no longer be refreshed.
          if (error instanceof ChatGPTSignInExpiredError)
            throw new GenerationRefusedError(SIGN_IN_EXPIRED)
          throw error
        }
        if (response.status === 401) throw new GenerationRefusedError(SIGN_IN_EXPIRED)
        if (response.status >= 400 && response.status < 500) {
          throw new GenerationRefusedError(await refusalMessage(response))
        }
        if (!response.ok) throw new Error(`Image generation failed (HTTP ${response.status})`)
        return pictureIn(response)
      })
    }
  }
}
