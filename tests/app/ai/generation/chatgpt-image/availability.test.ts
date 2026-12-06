import { afterEach, describe, expect, test } from 'bun:test'

import { createDeferred } from '@open-pencil/std/async'
import { expectDefined } from '@open-pencil/test-support/assert'

import { registerAIChatEffects } from '@/app/ai/chat/storage'
import {
  imageGenerationAvailability,
  imageGenerationAvailabilityOf,
  imageGenerationState,
  profileGeneratesImages,
  refreshImageGenerationAvailability,
  setImageGenerationEnabled
} from '@/app/ai/generation/chatgpt-image/availability'
import { aiModelSettings, setModelConnectionAPIKey } from '@/app/ai/models'
import { serializeChatGPTCredential } from '@/app/ai/providers/chatgpt/credential'
import { aiToolOverrides } from '@/app/ai/tools/preferences'

import { credential } from '#tests/helpers/ai/chatgpt'
import { chatGPTDesignModelSettings } from '#tests/helpers/ai/settings'

const CHATGPT = { id: 'connection-default', providerID: 'chatgpt' as const }
const OTHER = { id: 'c-openai', providerID: 'openai' as const }

const originalSettings = aiModelSettings.value
const originalState = imageGenerationAvailability.value
const originalOverrides = aiToolOverrides.value

afterEach(() => {
  aiModelSettings.value = originalSettings
  imageGenerationAvailability.value = originalState
  aiToolOverrides.value = originalOverrides
})

/** Gives the chat's effects, which refresh asynchronously, time to read the store. */
async function effectsSettle(): Promise<void> {
  for (let turn = 0; turn < 50; turn++) {
    await new Promise((resolve) => {
      setTimeout(resolve, 0)
    })
  }
}

describe('image generation availability', () => {
  test('a connection is unavailable, signed out, on the Free plan, or available', async () => {
    const unread = () => {
      throw new Error('must not read')
    }
    expect(await imageGenerationAvailabilityOf(OTHER, unread)).toBe('unavailable')
    expect(await imageGenerationAvailabilityOf(CHATGPT, async () => null)).toBe('signed-out')
    expect(
      await imageGenerationAvailabilityOf(CHATGPT, async () =>
        serializeChatGPTCredential(credential({ plan: 'free' }))
      )
    ).toBe('paid-plan')
    expect(
      await imageGenerationAvailabilityOf(CHATGPT, async () =>
        serializeChatGPTCredential(credential())
      )
    ).toBe('available')
  })

  test('refresh replaces the map and leaves out a sign-in it cannot read', async () => {
    await refreshImageGenerationAvailability([CHATGPT, { ...CHATGPT, id: 'c-gone' }], async () =>
      serializeChatGPTCredential(credential())
    )
    expect(imageGenerationState(CHATGPT)).toBe('available')

    await refreshImageGenerationAvailability([CHATGPT], async () => {
      throw new Error('System credential operation failed')
    })
    expect(imageGenerationAvailability.value.has('c-gone')).toBe(false)
    expect(imageGenerationState(CHATGPT)).toBeNull()
  })

  test('a later refresh wins over one that started earlier', async () => {
    const slow = createDeferred<string | null>()
    const earlier = refreshImageGenerationAvailability([CHATGPT], () => slow.promise)
    await refreshImageGenerationAvailability([CHATGPT], async () => null)
    slow.resolve(serializeChatGPTCredential(credential()))
    await earlier

    expect(imageGenerationState(CHATGPT)).toBe('signed-out')
  })

  test('the state of one connection needs no read where none helps', () => {
    imageGenerationAvailability.value = new Map()
    expect(imageGenerationState(OTHER)).toBe('unavailable')
    expect(imageGenerationState({ id: '', providerID: 'chatgpt' })).toBe('signed-out')
    expect(imageGenerationState(CHATGPT)).toBeNull()
    expect(imageGenerationState(undefined)).toBe('unavailable')
  })

  test('a profile generates with a paid sign-in and the tool on, and stops when signed out', () => {
    aiModelSettings.value = chatGPTDesignModelSettings()
    const profile = expectDefined(aiModelSettings.value.models[0])
    imageGenerationAvailability.value = new Map([[CHATGPT.id, 'available']])

    expect(profileGeneratesImages(profile)).toBe(false)
    setImageGenerationEnabled(true)
    expect(profileGeneratesImages(profile)).toBe(true)

    imageGenerationAvailability.value = new Map([[CHATGPT.id, 'signed-out']])
    expect(profileGeneratesImages(profile)).toBe(false)
  })

  test("the chat's effects follow a saved sign-in", async () => {
    aiModelSettings.value = chatGPTDesignModelSettings()
    registerAIChatEffects({ transport: () => undefined, harness: () => undefined })
    await effectsSettle()
    expect(imageGenerationState(CHATGPT)).toBe('signed-out')

    await setModelConnectionAPIKey(CHATGPT.id, serializeChatGPTCredential(credential()))
    await effectsSettle()
    expect(imageGenerationState(CHATGPT)).toBe('available')
  })
})
