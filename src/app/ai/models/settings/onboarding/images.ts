import { shallowRef, toValue, watch, type MaybeRefOrGetter } from 'vue'

import { acpAgentFor, type ACPAgentDef, type AIProviderID } from '@open-pencil/core/constants'

import {
  HOST_AGENT_MODELS,
  type AgentModelSource
} from '@/app/ai/models/settings/profile-editor/agent'

import type { AgentImageInput } from './plan'

/**
 * Whether each coding agent setup may use reads images: what it offered last time, or, when
 * nothing recent is remembered, what it says when started once. An agent that cannot be asked
 * stays unknown, and setup gives it no images.
 */
export function useAgentImageInput(
  providerIDs: MaybeRefOrGetter<readonly AIProviderID[]>,
  source: AgentModelSource = HOST_AGENT_MODELS
) {
  const imageInput = shallowRef<AgentImageInput>({})
  const asked = new Set<AIProviderID>()

  function note(providerID: AIProviderID, reads: boolean): void {
    imageInput.value = { ...imageInput.value, [providerID]: reads }
  }

  async function ask(providerID: AIProviderID, agent: ACPAgentDef): Promise<void> {
    const remembered = await source.remembered?.(agent).catch(() => null)
    if (remembered) note(providerID, remembered.offer.imageInput)
    if (remembered?.fresh) return
    // The agent may not be signed in yet; a remembered answer, if any, stands.
    const offer = await source.read(agent).catch(() => null)
    if (!offer) return
    note(providerID, offer.imageInput)
    void source.remember?.(agent, offer)
  }

  watch(
    () => toValue(providerIDs),
    (current) => {
      if (!source.available()) return
      for (const providerID of current) {
        const agent = acpAgentFor(providerID)
        if (!agent || asked.has(providerID)) continue
        asked.add(providerID)
        void ask(providerID, agent)
      }
    },
    { immediate: true }
  )

  return imageInput
}
