import { afterEach, describe, expect, test } from 'bun:test'

import { effectScope, nextTick, ref, type EffectScope } from 'vue'

import type { AIProviderID } from '@open-pencil/core/constants'
import { createDeferred, type Deferred } from '@open-pencil/std/async'

import type { RememberedAgentOffer } from '@/app/ai/agents/acp/offers'
import type { AgentOffer } from '@/app/ai/agents/acp/oneoff'
import { useAgentImageInput } from '@/app/ai/models/settings/onboarding/images'
import type { AgentModelSource } from '@/app/ai/models/settings/profile-editor/agent'

function offer(imageInput: boolean): AgentOffer {
  return { imageInput, models: [], choices: {} }
}

function agents(remembered: Partial<Record<string, RememberedAgentOffer>> = {}) {
  const answers: Deferred<AgentOffer>[] = []
  const asked: string[] = []
  const source: AgentModelSource = {
    available: () => true,
    read: (agent) => {
      asked.push(agent.id)
      const next = createDeferred<AgentOffer>()
      answers.push(next)
      return next.promise
    },
    remembered: async (agent) => remembered[agent.id] ?? null
  }
  return { source, answers, asked }
}

const scopes: EffectScope[] = []
afterEach(() => {
  for (const scope of scopes.splice(0)) scope.stop()
})

function imagesFor(providerIDs: AIProviderID[], source: AgentModelSource) {
  const selected = ref(providerIDs)
  const scope = effectScope()
  scopes.push(scope)
  const images = scope.run(() => useAgentImageInput(selected, source))
  if (!images) throw new Error('Image input was not read.')
  return { selected, images }
}

async function settle() {
  for (let i = 0; i < 5; i++) await nextTick()
}

describe('whether setup agents read images', () => {
  test('uses a recent remembered offer without starting the agent', async () => {
    const { source, asked } = agents({ codex: { offer: offer(true), fresh: true } })
    const { images } = imagesFor(['acp:codex'], source)
    await settle()
    expect(images.value).toEqual({ 'acp:codex': true })
    expect(asked).toEqual([])
  })

  test('asks an agent once when nothing recent is remembered, ignoring other providers', async () => {
    const { source, answers, asked } = agents({ codex: { offer: offer(false), fresh: false } })
    const { selected, images } = imagesFor(['acp:codex', 'openai', 'harness:pi'], source)
    await settle()
    expect(images.value).toEqual({ 'acp:codex': false })
    answers[0]?.resolve(offer(true))
    await settle()
    expect(images.value).toEqual({ 'acp:codex': true })
    selected.value = ['acp:codex', 'acp:claude-code']
    await settle()
    expect(asked).toEqual(['codex', 'claude-code'])
  })

  test('leaves an agent unknown when it cannot be asked', async () => {
    const { source, answers } = agents()
    const { images } = imagesFor(['acp:codex'], source)
    await settle()
    answers[0]?.reject(new Error('not signed in'))
    await settle()
    expect(images.value).toEqual({})
  })
})
