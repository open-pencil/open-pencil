import { expect, test } from 'bun:test'

import { ACP_AGENTS } from '@open-pencil/core/constants'
import { expectDefined } from '@open-pencil/test-support/assert'

import { agentModelName, rememberAgentOffer, withKeptChoices } from '@/app/ai/agents/acp/offers'
import type { AgentOffer } from '@/app/ai/agents/acp/oneoff'

const grok = expectDefined(
  ACP_AGENTS.find((agent) => agent.id === 'grok-build'),
  'Grok Build agent'
)

test('a model is named as the agent names it once its offer is known, and by nothing before', async () => {
  expect(agentModelName(grok, 'fast')).toBeNull()
  await rememberAgentOffer(grok, {
    imageInput: true,
    models: [{ id: 'fast', name: 'Grok Fast 4.7' }],
    choices: {}
  })
  expect(agentModelName(grok, 'fast')).toBe('Grok Fast 4.7')
  expect(agentModelName(grok, 'not-listed')).toBeNull()
})

const effort = (current: string) => ({
  thought_level: { name: 'Effort', current, values: [{ id: current, name: current }] }
})

test('a fresh offer keeps choices read for models it still lists and drops the rest', () => {
  const remembered: AgentOffer = {
    imageInput: true,
    models: [
      { id: 'fast', name: 'Fast' },
      { id: 'gone', name: 'Gone' }
    ],
    choices: { '': effort('low'), fast: effort('low'), gone: effort('low') }
  }
  const fresh: AgentOffer = {
    imageInput: true,
    models: [{ id: 'fast', name: 'Fast' }],
    choices: { '': effort('high') }
  }
  expect(withKeptChoices(fresh, remembered).choices).toEqual({
    '': effort('high'),
    fast: effort('low')
  })
  expect(withKeptChoices(fresh, null)).toBe(fresh)
})
