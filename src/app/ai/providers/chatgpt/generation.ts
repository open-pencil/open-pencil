import { isValid, toUint8Array } from 'js-base64'
import { createFetch, FetchError, type FetchResponse } from 'ofetch'
import { joinURL } from 'ufo'
import * as v from 'valibot'

import { MAX_IMAGE_FETCH_BYTES } from '@open-pencil/core/figma-api'
import {
  type AspectRatio,
  GenerationRefusedError,
  type ImageGenerationRequest,
  type ImageGenerator
} from '@open-pencil/core/tools'
import { imageDataURL, imageMimeType, imageSize } from '@open-pencil/scene-graph/images'
import { MINUTE_MS, withDeadline } from '@open-pencil/std/timing'

import type { ModelCredentialStore } from '@/app/ai/providers/types'
import type { FetchFunction } from '@/app/http/types'
import { isTauri } from '@/app/tauri/env'
import { createTauriFetch } from '@/app/tauri/http'

import { chatGPTFetch } from './adapter'
import { parseChatGPTCredential } from './credential'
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

export interface ChatGPTImageGeneratorOptions {
  fetch?: FetchFunction
  /** How long one generation may take; the default above, which no test waits for. */
  deadlineMs?: number
}

/** The plan that cannot generate; it is refused before the backend counts a request. */
const FREE_PLAN = 'free'
/** The proportions the backend draws in, which it reads from the prompt's last line. */
const ASPECT_RATIOS = ['1:1', '3:2', '2:3', '4:3', '3:4', '16:9', '9:16'] as const
/** The references one edit takes. */
const MAX_REFERENCES = 5
/** What the references may weigh together; the backend reads them as data URLs. */
const MAX_REFERENCE_BYTES = 8 * 1024 * 1024
const SIGN_IN_EXPIRED = new ChatGPTSignInExpiredError().message

const imageResponseSchema = v.looseObject({
  data: v.pipe(v.array(v.looseObject({ b64_json: v.string() })), v.minLength(1))
})
const refusalBodySchema = v.looseObject({
  error: v.optional(v.looseObject({ message: v.optional(v.string()) }))
})

/** The backend's own reason for a refusal, or its status when the body says nothing. */
function refusalMessage(response: FetchResponse<unknown>): string {
  const parsed = v.safeParse(refusalBodySchema, response._data)
  const message = parsed.success ? parsed.output.error?.message : undefined
  return message ?? `Image generation was refused (HTTP ${response.status})`
}

/** The one picture the backend made, which it sends as Base64 inside JSON. */
function pictureIn(response: FetchResponse<unknown>): Uint8Array {
  const parsed = v.safeParse(imageResponseSchema, response._data)
  const encoded = parsed.success ? parsed.output.data[0]?.b64_json : undefined
  if (!encoded || !isValid(encoded)) throw new Error('The image backend returned no image')
  const data = toUint8Array(encoded)
  if (!imageSize(data) || imageMimeType(data) !== 'image/png') {
    throw new Error('The image backend returned no PNG')
  }
  return data
}

/** The line that ends a prompt; the backend reads the picture's proportions from it. */
function aspectRatioLine(aspectRatio: AspectRatio): string {
  const [width, height] = aspectRatio.split(':').map(Number)
  let shape = 'portrait (vertical)'
  if (width === height) shape = 'square'
  else if (width > height) shape = 'landscape (horizontal)'
  return `Aspect ratio: ${aspectRatio}, ${shape} canvas.`
}

/**
 * Generates `generate_image`'s images through the person's ChatGPT plan, with the Codex backend
 * Codex CLI draws with: a generation without references, an edit with them, each answered by one
 * PNG. The sign-in is read from `store` for each image, so a refresh or a new plan counts at once.
 */
export function chatGPTImageGenerator(
  store: ModelCredentialStore,
  options: ChatGPTImageGeneratorOptions = {}
): ImageGenerator {
  return {
    aspectRatios: ASPECT_RATIOS,
    maxReferences: MAX_REFERENCES,
    async generate({ prompt, aspectRatio, references = [] }: ImageGenerationRequest) {
      const bytes = references.reduce((sum, reference) => sum + reference.byteLength, 0)
      if (bytes > MAX_REFERENCE_BYTES) {
        throw new GenerationRefusedError(
          `The references take ${Math.ceil(bytes / 1024 / 1024)} MB together; ChatGPT takes ` +
            `at most ${MAX_REFERENCE_BYTES / 1024 / 1024} MB. Pass fewer or smaller layers.`
        )
      }
      // One deadline covers reading the sign-in, a refresh of it before the request, and the
      // request itself. A refresh that has started goes on and keeps its tokens, as its old
      // refresh token is spent either way: the call fails at the deadline without waiting for it.
      return withDeadline(options.deadlineMs ?? IMAGE_GENERATION_DEADLINE_MS, async (signal) => {
        const credential = parseChatGPTCredential((await store.load()) ?? '')
        if (!credential) throw new GenerationRefusedError(SIGN_IN_EXPIRED)
        if (credential.plan === FREE_PLAN) {
          throw new GenerationRefusedError(
            'ChatGPT image generation needs a paid ChatGPT plan (Plus, Pro, or Business).'
          )
        }
        const request = createFetch({ fetch: chatGPTFetch(credential, store, options.fetch) })
        const editing = references.length > 0
        let response: FetchResponse<unknown>
        try {
          response = await request.raw<unknown>(
            joinURL(CHATGPT_CODEX_BASE_URL, 'images', editing ? 'edits' : 'generations'),
            {
              method: 'POST',
              // A redirect would carry the sign-in on to somewhere it was not meant for.
              redirect: 'manual',
              body: {
                model: 'gpt-image-2',
                prompt: `${prompt}\n${aspectRatioLine(aspectRatio)}`,
                quality: 'auto',
                size: 'auto',
                ...(editing && {
                  images: references.map((reference) => ({ image_url: imageDataURL(reference) }))
                })
              },
              // Each generation counts against the plan, so a failed one is never sent again.
              retry: false,
              ignoreResponseError: true,
              signal
            }
          )
        } catch (error) {
          // ofetch wraps what the transport threw; the signed fetch throws this one when the
          // sign-in can no longer be refreshed.
          const cause =
            error instanceof FetchError && error.cause instanceof Error ? error.cause : error
          if (cause instanceof ChatGPTSignInExpiredError) {
            throw new GenerationRefusedError(SIGN_IN_EXPIRED)
          }
          throw cause
        }
        if (response.status === 401) throw new GenerationRefusedError(SIGN_IN_EXPIRED)
        if (response.status >= 400 && response.status < 500) {
          throw new GenerationRefusedError(refusalMessage(response))
        }
        if (!response.ok) throw new Error(`Image generation failed (HTTP ${response.status})`)
        return pictureIn(response)
      })
    }
  }
}
