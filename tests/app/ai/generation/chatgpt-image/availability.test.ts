import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import { effectScope, type EffectScope } from 'vue'

import { setImageGenerationProvider } from '@open-pencil/core/tools'
import { createDeferred } from '@open-pencil/std/async'
import { expectDefined } from '@open-pencil/test-support/assert'

import { registerAIChatEffects } from '@/app/ai/chat/storage'
import {
  imageGenerationAvailability,
  imageGenerationAvailabilityOf,
  imageGenerationDraftState,
  imageGenerationState,
  profileGeneratesImages,
  refreshImageGenerationAvailability,
  setImageGenerationEnabled,
  type ImageGenerationAvailability
} from '@/app/ai/generation/chatgpt-image/availability'
import {
  aiModelSettings,
  createModelProfileDraft,
  modelConnectionCredentialStore,
  resolveModelConnectionAPIKey,
  setModelConnectionAPIKey
} from '@/app/ai/models'
import { serializeChatGPTCredential } from '@/app/ai/providers/chatgpt/credential'
import { aiToolOverrides } from '@/app/ai/tools/preferences'
import { notifyNativeCredentialAccessRecovered } from '@/app/settings/credentials/access-state'
import { appCredentialStore } from '@/app/settings/credentials/app'

import { credential } from '#tests/helpers/ai/chatgpt'
import { chatGPTDesignModelSettings, freshInstallModelSettings } from '#tests/helpers/ai/settings'

const CHATGPT = { id: 'connection-default', providerID: 'chatgpt' as const }
const OTHER = { id: 'c-openai', providerID: 'openai' as const }

const originalSettings = aiModelSettings.value
const originalState = imageGenerationAvailability.value
const originalOverrides = aiToolOverrides.value
/** The chat's effects of one test, which are stopped before the settings go back. */
let scope: EffectScope | undefined
/** The sign-in a test replaced, put back while its connection still exists. */
let replacedSignIn: string | null | undefined

afterEach(async () => {
  scope?.stop()
  scope = undefined
  if (replacedSignIn !== undefined) await setModelConnectionAPIKey(CHATGPT.id, replacedSignIn ?? '')
  replacedSignIn = undefined
  aiModelSettings.value = originalSettings
  imageGenerationAvailability.value = originalState
  aiToolOverrides.value = originalOverrides
  setImageGenerationProvider(null)
})

/** Lets the chat's effects, which read the store asynchronously, run until `stop` holds. */
async function until(stop: () => boolean): Promise<void> {
  for (let turn = 0; !stop() && turn < 500; turn++) {
    await new Promise((resolve) => {
      setTimeout(resolve, 0)
    })
  }
}

async function untilState(state: ImageGenerationAvailability): Promise<void> {
  await until(() => imageGenerationState(CHATGPT) === state)
  expect(imageGenerationState(CHATGPT)).toBe(state)
}

/** A Design model on ChatGPT saved with `sign-in`, and the chat's effects following it. */
async function followSignIn(signIn: string | null): Promise<void> {
  aiModelSettings.value = chatGPTDesignModelSettings()
  replacedSignIn = await resolveModelConnectionAPIKey(CHATGPT.id)
  await setModelConnectionAPIKey(CHATGPT.id, signIn ?? '')
  scope = effectScope()
  scope.run(() => registerAIChatEffects({ transport: () => undefined, harness: () => undefined }))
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

  test('a model being edited is read from the sign-in in its key field, then the connection it reuses', () => {
    aiModelSettings.value = freshInstallModelSettings()
    const other = createModelProfileDraft()
    other.providerID = 'openai'
    expect(imageGenerationDraftState(other, serializeChatGPTCredential(credential()))).toBe(
      'unavailable'
    )

    // A new ChatGPT model, before anything was typed or signed in, and no saved ChatGPT
    // connection to reuse.
    aiModelSettings.value = freshInstallModelSettings()
    const draft = createModelProfileDraft()
    draft.providerID = 'chatgpt'
    expect(imageGenerationDraftState(draft, '')).toBe('signed-out')

    // A saved ChatGPT connection, which a new model of that provider is saved on: read from its
    // sign-in, and nothing until it is read.
    aiModelSettings.value = chatGPTDesignModelSettings()
    imageGenerationAvailability.value = new Map()
    expect(imageGenerationDraftState(draft, '')).toBeNull()
    imageGenerationAvailability.value = new Map([[CHATGPT.id, 'signed-out']])
    expect(imageGenerationDraftState(draft, '')).toBe('signed-out')

    // The sign-in just made for it, which Save stores.
    expect(imageGenerationDraftState(draft, serializeChatGPTCredential(credential()))).toBe(
      'available'
    )
    expect(
      imageGenerationDraftState(draft, serializeChatGPTCredential(credential({ plan: 'free' })))
    ).toBe('paid-plan')

    // Without one, the connection the model is saved on, when its sign-in was read.
    imageGenerationAvailability.value = new Map([[CHATGPT.id, 'paid-plan']])
    expect(imageGenerationDraftState(draft, '')).toBe('paid-plan')
    const saved = createModelProfileDraft(expectDefined(aiModelSettings.value.models[0]).id)
    expect(imageGenerationDraftState(saved, '')).toBe('paid-plan')
  })

  test("the chat's effects follow a saved sign-in", async () => {
    await followSignIn(null)
    await untilState('signed-out')

    await setModelConnectionAPIKey(CHATGPT.id, serializeChatGPTCredential(credential()))
    await untilState('available')
  })

  test('the effects follow a refreshed sign-in that changed its plan', async () => {
    await followSignIn(serializeChatGPTCredential(credential({ plan: 'free' })))
    await untilState('paid-plan')

    // A token refresh saves the sign-in again, as one with the plan the account now has.
    await modelConnectionCredentialStore(CHATGPT.id).save(serializeChatGPTCredential(credential()))
    await untilState('available')
  })

  test('the effects read the sign-in again once native credential access is recovered', async () => {
    const warned = spyOn(console, 'warn').mockImplementation(() => undefined)
    let read: { mockRestore: () => void } | undefined
    try {
      await followSignIn(serializeChatGPTCredential(credential()))
      await untilState('available')

      // The native store then refuses to give the sign-in, as a keychain the person has locked
      // again: the effects start over, as after a restart, and both are left without it.
      read = spyOn(appCredentialStore, 'read').mockRejectedValue(
        new Error('System credential operation failed')
      )
      expectDefined(scope).run(() =>
        registerAIChatEffects({ transport: () => undefined, harness: () => undefined })
      )
      await until(() => warned.mock.calls.length > 0)
      await until(() => imageGenerationState(CHATGPT) === null)

      // Settings → Retry gave access again.
      read.mockRestore()
      notifyNativeCredentialAccessRecovered()
      await untilState('available')
    } finally {
      read?.mockRestore()
      warned.mockRestore()
    }
  })
})
