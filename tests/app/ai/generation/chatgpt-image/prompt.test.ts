import { afterEach, expect, test } from 'bun:test'

import {
  imageGenerationAvailability,
  setImageGenerationEnabled
} from '@/app/ai/generation/chatgpt-image/availability'
import { imageGenerationOffNote } from '@/app/ai/generation/chatgpt-image/prompt'
import { aiModelSettings } from '@/app/ai/models'
import { aiToolOverrides } from '@/app/ai/tools/preferences'

import { chatGPTDesignModelSettings, freshInstallModelSettings } from '#tests/helpers/ai/settings'

const originalSettings = aiModelSettings.value
const originalState = imageGenerationAvailability.value
const originalOverrides = aiToolOverrides.value

afterEach(() => {
  aiModelSettings.value = originalSettings
  imageGenerationAvailability.value = originalState
  aiToolOverrides.value = originalOverrides
})

test('the note stands in while a paid sign-in could generate and the tool is off', () => {
  aiModelSettings.value = chatGPTDesignModelSettings()
  imageGenerationAvailability.value = new Map([['connection-default', 'available']])
  expect(imageGenerationOffNote()).toBeTypeOf('string')

  setImageGenerationEnabled(true)
  expect(imageGenerationOffNote()).toBeNull()

  // With the tool off again, so each case reaches what it is about.
  setImageGenerationEnabled(false)
  imageGenerationAvailability.value = new Map([['connection-default', 'paid-plan']])
  expect(imageGenerationOffNote()).toBeNull()

  aiModelSettings.value = freshInstallModelSettings()
  expect(imageGenerationOffNote()).toBeNull()

  // Back on ChatGPT, with a sign-in nothing could read yet.
  aiModelSettings.value = chatGPTDesignModelSettings()
  imageGenerationAvailability.value = new Map()
  expect(imageGenerationOffNote()).toBeNull()
})
