import { computed } from 'vue'

import { resolveAgentStepLimit } from '@/app/ai/reply/step-limit'
import {
  appPreferences,
  storedPreferences,
  type ChangePreviewSize,
  type ReasoningDisplay,
  type TokenUsageDisplay
} from '@/app/settings/preferences/store'

export const maxAgentSteps = computed({
  get: () => resolveAgentStepLimit(appPreferences.value.chat.maxAgentSteps),
  set: (value: number) => {
    appPreferences.value = {
      ...storedPreferences(),
      chat: { ...storedPreferences().chat, maxAgentSteps: resolveAgentStepLimit(value) }
    }
  }
})

export const reasoningDisplay = computed({
  get: () => appPreferences.value.chat.reasoningDisplay,
  set: (reasoningDisplay: ReasoningDisplay) => {
    appPreferences.value = {
      ...storedPreferences(),
      chat: { ...storedPreferences().chat, reasoningDisplay }
    }
  }
})

export const changePreviewSize = computed({
  get: () => appPreferences.value.chat.changePreviewSize,
  set: (changePreviewSize: ChangePreviewSize) => {
    appPreferences.value = {
      ...storedPreferences(),
      chat: { ...storedPreferences().chat, changePreviewSize }
    }
  }
})

export const compactAutomatically = computed({
  get: () => appPreferences.value.chat.compactAutomatically,
  set: (compactAutomatically: boolean) => {
    appPreferences.value = {
      ...storedPreferences(),
      chat: { ...storedPreferences().chat, compactAutomatically }
    }
  }
})

export const tokenUsageDisplay = computed({
  get: () => appPreferences.value.chat.tokenUsage,
  set: (tokenUsage: TokenUsageDisplay) => {
    appPreferences.value = {
      ...storedPreferences(),
      chat: { ...storedPreferences().chat, tokenUsage }
    }
  }
})

export const promptSuggestions = computed({
  get: () => appPreferences.value.chat.promptSuggestions,
  set: (promptSuggestions: boolean) => {
    appPreferences.value = {
      ...storedPreferences(),
      chat: { ...storedPreferences().chat, promptSuggestions }
    }
  }
})
