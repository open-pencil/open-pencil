import { afterEach, beforeEach, expect, test } from 'bun:test'

import { createChatChoices } from '@/app/ai/chat/thinking'
import {
  modelSettingsSnapshot,
  replaceAIModelSettings,
  setModelRoleAssignment,
  type AIModelSettings
} from '@/app/ai/models'

const OFFERED = {
  thought_level: { name: 'Effort', current: 'max', values: [{ id: 'max', name: 'Max' }] },
  mode: { name: 'Mode', current: 'auto', values: [] }
}

let original: AIModelSettings
let choices = createChatChoices()

/** Two Claude Code profiles, which may run models that offer different efforts. */
function settings(): AIModelSettings {
  const profile = (id: `model-${string}`, modelID: string) => ({
    id,
    name: id,
    connectionId: 'connection-claude',
    modelID,
    customModelID: '',
    maxOutputTokens: 16384,
    thinkingLevel: 'default' as const,
    capabilities: ['tools' as const]
  })
  return {
    version: 1,
    connections: [
      {
        id: 'connection-claude',
        providerID: 'acp:claude-code',
        customBaseURL: '',
        customAPIType: 'completions',
        credentialProfileId: ''
      }
    ],
    models: [profile('model-opus', 'opus'), profile('model-haiku', 'haiku')],
    assignments: { design: 'model-opus', review: 'design', fast: 'design', vision: null }
  }
}

beforeEach(() => {
  choices = createChatChoices()
  original = modelSettingsSnapshot()
  replaceAIModelSettings(settings())
})

afterEach(() => {
  replaceAIModelSettings(original)
})

test('the composer offers a session’s options only for the profile it started from', () => {
  choices.agentSessionChoices.value = {
    profileId: 'model-opus',
    modelID: 'opus',
    choices: OFFERED,
    defaults: {}
  }
  // An option with no values to choose from is left out.
  expect(choices.chatAgentOptions.value).toEqual({ thought_level: OFFERED.thought_level })
  // Haiku's options were never read, so it offers none until its own session reports them.
  setModelRoleAssignment('design', 'model-haiku')
  expect(choices.chatAgentOptions.value).toBeNull()
})

test('the composer drops a session’s options once its profile runs another model', () => {
  choices.agentSessionChoices.value = {
    profileId: 'model-opus',
    modelID: 'opus',
    choices: OFFERED,
    defaults: { thought_level: 'max' }
  }
  const [opus, haiku] = settings().models
  replaceAIModelSettings({ ...settings(), models: [{ ...opus, modelID: 'sonnet' }, haiku] })
  expect(choices.chatAgentOptions.value).toBeNull()
  expect(choices.chatAgentDefaults.value).toEqual({})
})

test('the composer’s choices go over the profile’s, for the profile they were made for', () => {
  const [opus, haiku] = settings().models
  replaceAIModelSettings({
    ...settings(),
    models: [{ ...opus, agentChoices: { thought_level: 'low', mode: 'auto' } }, haiku]
  })
  choices.chooseAgentOption('mode', 'plan')
  expect(choices.chatAgentChoices.value).toEqual({ thought_level: 'low', mode: 'plan' })
  setModelRoleAssignment('design', 'model-haiku')
  expect(choices.chatAgentChoices.value).toEqual({})
})

test('another model drops the composer’s effort for its profile, and keeps its modes', () => {
  choices.chooseAgentOptions({ thought_level: 'max', mode: 'plan' })
  const [opus, haiku] = settings().models
  replaceAIModelSettings({ ...settings(), models: [{ ...opus, modelID: 'sonnet' }, haiku] })
  expect(choices.chatAgentChoices.value).toEqual({ mode: 'plan' })
})

test('each chat keeps its own choices', () => {
  const other = createChatChoices()
  choices.chooseAgentOption('mode', 'plan')
  expect(choices.chatAgentChoices.value).toEqual({ mode: 'plan' })
  expect(other.chatAgentChoices.value).toEqual({})
})
