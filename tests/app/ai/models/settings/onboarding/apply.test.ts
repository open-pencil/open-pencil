import { describe, expect, test } from 'bun:test'

import { parseAIModelSettings, type AIModelSettings } from '@/app/ai/models'
import {
  applyOnboardingPlan,
  isUnconfiguredModelSettings
} from '@/app/ai/models/settings/onboarding/apply'
import { currentOnboardingModels } from '@/app/ai/models/settings/onboarding/current'
import { planOnboarding, type OnboardingAnswers } from '@/app/ai/models/settings/onboarding/plan'

import { defaultModel, recommendedRoles } from '#tests/helpers/ai/model-catalog'
import { freshInstallModelSettings } from '#tests/helpers/ai/settings'

const freshInstall = freshInstallModelSettings
const openRouterRoles = recommendedRoles('openrouter')

function configured(): AIModelSettings {
  return {
    version: 1,
    connections: [
      {
        id: 'connection-anthropic',
        providerID: 'anthropic',
        customBaseURL: '',
        customAPIType: 'completions',
        credentialProfileId: 'connection-anthropic'
      }
    ],
    models: [
      {
        id: 'model-opus',
        name: 'Claude Opus 5',
        connectionId: 'connection-anthropic',
        modelID: 'claude-opus-5',
        customModelID: '',
        maxOutputTokens: 32_000,
        thinkingLevel: 'high',
        capabilities: ['tools', 'vision']
      }
    ],
    assignments: { design: 'model-opus', review: 'model-opus', fast: null, vision: 'design' }
  }
}

function sequentialIds() {
  let next = 0
  return () => `id-${++next}`
}

function apply(
  settings: AIModelSettings,
  answers: OnboardingAnswers,
  details: Parameters<typeof applyOnboardingPlan>[0]['details'] = {}
) {
  return applyOnboardingPlan({
    settings,
    plan: planOnboarding(answers, {
      agentsAvailable: true,
      current: currentOnboardingModels(settings)
    }),
    details,
    createId: sequentialIds()
  })
}

describe('applyOnboardingPlan', () => {
  test('replaces the empty fresh-install profile with the planned models', () => {
    const { settings, connectionIds } = apply(freshInstall(), {
      goals: ['design', 'vision'],
      access: ['openrouter'],
      spending: 'existing'
    })
    expect(settings.models).toEqual([
      expect.objectContaining({
        id: 'model-id-2',
        connectionId: 'connection-id-1',
        modelID: defaultModel('openrouter'),
        capabilities: ['tools', 'vision']
      }),
      // The models the provider recommends for reviews and for quick work.
      expect.objectContaining({
        id: 'model-id-3',
        connectionId: 'connection-id-1',
        modelID: openRouterRoles.review
      }),
      expect.objectContaining({ id: 'model-id-4', connectionId: 'connection-id-1' })
    ])
    expect(settings.models[2]?.modelID).toBe(openRouterRoles.fast)
    expect(settings.connections.map((connection) => connection.id)).toEqual(['connection-id-1'])
    expect(settings.assignments).toEqual({
      design: 'model-id-2',
      review: 'model-id-3',
      fast: 'model-id-4',
      vision: 'design'
    })
    expect(connectionIds).toEqual({ openrouter: 'connection-id-1' })
  })

  test('produces settings the store accepts unchanged', () => {
    const { settings } = apply(freshInstall(), {
      goals: ['design', 'vision'],
      access: ['acp:claude-code', 'google'],
      spending: 'existing'
    })
    expect(parseAIModelSettings(settings)).toEqual(settings)
  })

  test('lets review and fast work follow an agent that takes the design role', () => {
    const { settings } = apply(freshInstall(), {
      goals: ['design'],
      access: ['acp:codex'],
      spending: 'existing'
    })
    expect(settings.assignments).toMatchObject({ review: 'design', fast: 'design', vision: null })
    expect(parseAIModelSettings(settings)?.assignments).toEqual(settings.assignments)
  })

  test('clears a vision role that follows a design agent without image input', () => {
    const { settings } = apply(configured(), {
      goals: ['design'],
      access: ['acp:codex'],
      spending: 'existing'
    })
    expect(settings.assignments).toMatchObject({ review: 'model-opus', vision: null })
    expect(parseAIModelSettings(settings)?.assignments).toEqual(settings.assignments)
  })

  test('turns on image input for the profile of an agent that reads images', () => {
    const before = freshInstall()
    const first = applyOnboardingPlan({
      settings: before,
      plan: planOnboarding(
        { goals: ['design'], access: ['acp:codex'], spending: 'existing' },
        { agentsAvailable: true, current: currentOnboardingModels(before) }
      ),
      details: {},
      createId: sequentialIds()
    }).settings
    expect(first.models).toEqual([expect.objectContaining({ capabilities: ['tools'] })])

    const { settings } = applyOnboardingPlan({
      settings: first,
      plan: planOnboarding(
        { goals: ['design', 'vision'], access: ['acp:codex'], spending: 'existing' },
        {
          agentsAvailable: true,
          current: currentOnboardingModels(first),
          agentImages: { 'acp:codex': true }
        }
      ),
      details: {},
      createId: sequentialIds()
    })
    expect(settings.models).toEqual([
      expect.objectContaining({ id: first.models[0]?.id, capabilities: ['tools', 'vision'] })
    ])
    expect(settings.assignments).toMatchObject({ design: first.models[0]?.id, vision: 'design' })
    expect(parseAIModelSettings(settings)).toEqual(settings)
  })

  test('reuses a matching connection and profile and keeps advanced settings', () => {
    const before = configured()
    before.models.push({
      id: 'model-sonnet',
      name: 'Claude Sonnet 5',
      connectionId: 'connection-anthropic',
      modelID: 'claude-sonnet-5',
      customModelID: '',
      maxOutputTokens: 64_000,
      thinkingLevel: 'low',
      capabilities: ['tools', 'vision']
    })
    before.assignments = { design: 'model-sonnet', review: 'model-opus', fast: null, vision: null }
    const { settings, connectionIds } = apply(before, {
      goals: ['design'],
      access: ['anthropic'],
      spending: 'existing'
    })
    expect(settings.connections).toEqual(before.connections)
    expect(settings.models).toEqual(before.models)
    // Review and fast work are never asked about, so an explicit none stays none.
    expect(settings.assignments).toEqual(before.assignments)
    expect(connectionIds).toEqual({})

    const again = apply(settings, {
      goals: ['design'],
      access: ['anthropic'],
      spending: 'existing'
    })
    expect(again.settings).toEqual(settings)
  })

  test('reuses a catalog profile it would otherwise create', () => {
    const before = freshInstall()
    before.connections.push({
      id: 'connection-anthropic',
      providerID: 'anthropic',
      customBaseURL: '',
      customAPIType: 'completions',
      credentialProfileId: 'connection-anthropic'
    })
    before.models.push({
      id: 'model-sonnet',
      name: 'Sonnet',
      connectionId: 'connection-anthropic',
      modelID: defaultModel('anthropic'),
      customModelID: '',
      maxOutputTokens: 64_000,
      thinkingLevel: 'low',
      capabilities: ['tools', 'vision']
    })
    const { settings, connectionIds } = apply(before, {
      goals: ['design'],
      access: ['anthropic'],
      spending: 'existing'
    })
    expect(settings.assignments.design).toBe('model-sonnet')
    expect(settings.models.find((profile) => profile.id === 'model-sonnet')).toMatchObject({
      maxOutputTokens: 64_000,
      thinkingLevel: 'low'
    })
    expect(connectionIds).toEqual({ anthropic: 'connection-anthropic' })
  })

  test('keeps a working vision route for roles that were not asked about', () => {
    const before = configured()
    const { settings } = apply(before, {
      goals: ['vision'],
      access: ['openai'],
      spending: 'existing'
    })
    expect(settings.assignments).toEqual(before.assignments)
    expect(settings.models).toEqual(before.models)
  })

  test('stores the server address and model the person entered', () => {
    const { settings } = apply(
      freshInstall(),
      { goals: ['design'], access: ['openai-compatible'], spending: 'existing' },
      {
        'openai-compatible': {
          customBaseURL: ' http://localhost:11434/v1 ',
          customModelID: 'qwen3-coder:30b'
        }
      }
    )
    expect(settings.connections).toEqual([
      expect.objectContaining({
        providerID: 'openai-compatible',
        customBaseURL: 'http://localhost:11434/v1'
      })
    ])
    expect(settings.models).toEqual([
      expect.objectContaining({ name: 'qwen3-coder:30b', customModelID: 'qwen3-coder:30b' })
    ])
  })
})

describe('isUnconfiguredModelSettings', () => {
  test('recognizes only the empty fresh-install settings', () => {
    expect(isUnconfiguredModelSettings(freshInstall())).toBe(true)
    expect(isUnconfiguredModelSettings(configured())).toBe(false)
    const server = freshInstall()
    server.connections[0].customBaseURL = 'http://localhost:11434/v1'
    expect(isUnconfiguredModelSettings(server)).toBe(false)
  })
})

describe('applyOnboardingPlan with configured models', () => {
  test('keeps a configured profile with its own settings', () => {
    const before = configured()
    const { settings } = apply(before, {
      goals: ['design'],
      access: ['anthropic'],
      spending: 'existing'
    })
    expect(settings).toEqual(before)
  })

  test('does not give the vision role to a matching profile without image input', () => {
    const before = configured()
    before.models.push({
      id: 'model-gpt-text',
      name: 'GPT-5.6 text',
      connectionId: 'connection-openai',
      modelID: '',
      customModelID: 'gpt-5.6',
      maxOutputTokens: 16_384,
      thinkingLevel: 'default',
      capabilities: ['tools']
    })
    before.connections.push({
      id: 'connection-openai',
      providerID: 'openai',
      customBaseURL: '',
      customAPIType: 'completions',
      credentialProfileId: 'connection-openai'
    })
    // Opus cannot review images here, so vision has to come from OpenAI.
    before.models[0].capabilities = ['tools']
    before.assignments.vision = null
    const { settings } = apply(before, {
      goals: ['vision'],
      access: ['openai'],
      spending: 'existing'
    })
    const vision = settings.models.find((profile) => profile.id === settings.assignments.vision)
    expect(vision?.id).not.toBe('model-gpt-text')
    expect(vision?.capabilities).toContain('vision')
  })

  test('clears an explicit vision assignment to a profile without image input', () => {
    const before = configured()
    before.models[0].capabilities = ['tools']
    before.assignments.vision = 'model-opus'
    const { settings } = apply(before, { goals: ['design'], access: [], spending: 'existing' })
    expect(settings.assignments.vision).toBeNull()
  })
})
