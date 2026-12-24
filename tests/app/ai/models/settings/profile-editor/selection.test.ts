import { afterEach, describe, expect, test } from 'bun:test'

import { effectScope, nextTick, reactive, ref, type EffectScope } from 'vue'

import { createDeferred, type Deferred } from '@open-pencil/std/async'

import type { AgentOffer } from '@/app/ai/agents/acp/oneoff'
import type { AIModelProfileDraft } from '@/app/ai/models'
import type { AgentModelSource } from '@/app/ai/models/settings/profile-editor/agent'
import { useProfileModelSelection } from '@/app/ai/models/settings/profile-editor/selection'
import { createModelProfileDraft } from '@/app/ai/models/store'

const labels = ref({
  recommendedModels: 'Recommended',
  latestModels: 'Latest',
  allModels: 'All models',
  latest: 'Latest',
  customModelGroup: 'Custom',
  customModel: 'Custom model…',
  agentDefaultModel: 'Agent default',
  thinkingLevel: 'Thinking level'
})

const claudeCode: AgentOffer = {
  imageInput: true,
  models: [
    { id: 'default', name: 'Default' },
    { id: 'opus', name: 'Opus' },
    { id: 'sonnet', name: 'Sonnet' }
  ],
  choices: {}
}

const scopes: EffectScope[] = []
afterEach(() => {
  for (const scope of scopes.splice(0)) scope.stop()
})

/** A profile editor's model selection, over an agent that answers when the test says so. */
function editor(overrides: Partial<AIModelProfileDraft> = {}) {
  const answers: Deferred<AgentOffer>[] = []
  const source: AgentModelSource = {
    available: () => true,
    read: () => {
      const next = createDeferred<AgentOffer>()
      answers.push(next)
      return next.promise
    }
  }
  const draft = reactive({ ...createModelProfileDraft(), ...overrides })
  const scope = effectScope()
  scopes.push(scope)
  const selection = scope.run(() => useProfileModelSelection(draft, labels, source))
  if (!selection) throw new Error('The selection did not start.')
  return {
    draft,
    selection,
    /** Picks a provider, which starts the agent's read once the editor reacts. */
    async choose(providerID: AIModelProfileDraft['providerID']) {
      selection.updateProvider(providerID)
      await nextTick()
    },
    /** Answers the latest read and lets the editor react. */
    async answer(list: AgentOffer) {
      answers.at(-1)?.resolve(list)
      await nextTick()
      await nextTick()
    },
    /** Picks an entry of the model picker by what it shows. */
    pick(label: string) {
      const option = selection.modelOptions.value.find((candidate) => candidate.label === label)
      if (!option) throw new Error(`The picker has no ${label}.`)
      selection.updateModel(option.value)
    },
    /** What the model picker shows as chosen. */
    shown: () =>
      selection.modelOptions.value.find(
        (option) => option.value === selection.selectedModelValue.value
      )?.label
  }
}

describe('a coding agent’s capabilities in the profile editor', () => {
  test('start as tools, and take image input from what the agent reports', async () => {
    const seeing = editor()
    await seeing.choose('acp:claude-code')
    expect(seeing.draft.capabilities).toEqual(['tools'])
    await seeing.answer(claudeCode)
    expect(seeing.draft.capabilities).toEqual(['tools', 'vision'])

    const blind = editor()
    await blind.choose('acp:claude-code')
    await blind.answer({ ...claudeCode, imageInput: false })
    expect(blind.draft.capabilities).toEqual(['tools'])
  })

  test('keep what the person set, and what a saved profile has', async () => {
    const chosen = editor()
    await chosen.choose('acp:claude-code')
    chosen.selection.visionEnabled.value = false
    await chosen.answer(claudeCode)
    expect(chosen.draft.capabilities).toEqual(['tools'])

    const saved = editor({ providerID: 'acp:claude-code', capabilities: ['tools'] })
    await nextTick()
    await saved.answer(claudeCode)
    expect(saved.draft.capabilities).toEqual(['tools'])
  })

  test('cannot gain image input the agent said it lacks, but may before it has said', async () => {
    const waiting = editor()
    await waiting.choose('acp:claude-code')
    waiting.selection.visionEnabled.value = true
    expect(waiting.draft.capabilities).toEqual(['tools', 'vision'])

    const blind = editor()
    await blind.choose('acp:claude-code')
    await blind.answer({ ...claudeCode, imageInput: false })
    blind.selection.visionEnabled.value = true
    expect(blind.draft.capabilities).toEqual(['tools'])
    expect(blind.selection.visionEnabled.value).toBe(false)
  })

  test('are tools alone for Pi, whatever the provider before it could do', async () => {
    const pi = editor({ providerID: 'anthropic', capabilities: ['tools', 'vision'] })
    await pi.choose('harness:pi')
    expect(pi.draft.capabilities).toEqual(['tools'])
  })
})

describe('the model of a coding agent’s profile in the editor', () => {
  test('is the agent’s default, one it lists, or an ID the person types', async () => {
    const agent = editor()
    await agent.choose('acp:claude-code')
    await agent.answer(claudeCode)

    agent.pick('Opus')
    expect(agent.draft).toMatchObject({ modelID: 'opus', customModelID: '' })
    agent.pick('Agent default')
    expect(agent.draft).toMatchObject({ modelID: '', customModelID: '' })
    agent.pick('Custom model…')
    expect(agent.selection.customModelSelected.value).toBe(true)
    expect(agent.selection.supportsCustomModel.value).toBe(true)
  })

  test('lists the models an agent offers under the names it gives them, provider included', async () => {
    const agent = editor()
    await agent.choose('acp:opencode')
    await agent.answer({
      imageInput: true,
      models: [
        { id: 'nvidia/qwen3-35b-a3b', name: 'Nvidia / Qwen3 35B' },
        { id: 'kilo/anthropic/claude-fable-5', name: 'Kilo Gateway / Claude Fable 5' }
      ],
      choices: {}
    })
    expect(agent.selection.modelOptions.value).toMatchObject([
      { label: 'Agent default' },
      { label: 'Custom model…' },
      { value: 'nvidia/qwen3-35b-a3b', label: 'Nvidia / Qwen3 35B', group: 'All models' },
      { value: 'kilo/anthropic/claude-fable-5', label: 'Kilo Gateway / Claude Fable 5' }
    ])
  })

  test('is the one the profile names, even while the agent’s list is still coming', async () => {
    const agent = editor({ providerID: 'acp:claude-code', modelID: 'sonnet' })
    await nextTick()
    expect(agent.shown()).toBe('sonnet')
    await agent.answer(claudeCode)
    expect(agent.shown()).toBe('Sonnet')
  })

  test('shows the agent’s default for a profile that names none', () => {
    expect(editor({ providerID: 'acp:claude-code' }).shown()).toBe('Agent default')
  })
})

describe('the effort and modes of a coding agent’s profile in the editor', () => {
  const withChoices: AgentOffer = {
    ...claudeCode,
    choices: {
      '': {
        thought_level: {
          name: 'Effort',
          current: 'default',
          values: [
            { id: 'default', name: 'Default' },
            { id: 'max', name: 'Max' }
          ]
        },
        mode: {
          name: 'Mode',
          current: 'auto',
          values: [
            { id: 'auto', name: 'Auto' },
            { id: 'plan', name: 'Plan' }
          ]
        }
      }
    }
  }

  /** The values each select lists, by its option's category. */
  function listed(profile: ReturnType<typeof editor>) {
    return profile.selection.agentOptionControls.value.map((control) => [
      control.category,
      control.options.map((option) => option.value)
    ])
  }

  test('lists the agent’s own pick first, then each option’s values by the agent’s names', async () => {
    const profile = editor()
    await profile.choose('acp:claude-code')
    await profile.answer(withChoices)
    const [effort, mode] = profile.selection.agentOptionControls.value
    const agentDefault = effort.options[0].value
    expect(listed(profile)).toEqual([
      ['thought_level', [agentDefault, 'default', 'max']],
      ['mode', [agentDefault, 'auto', 'plan']]
    ])
    expect(mode.options.slice(1).map((option) => option.label)).toEqual(
      (withChoices.choices['']?.mode?.values ?? []).map((value) => value.name)
    )
    profile.selection.setAgentOption('mode', 'plan')
    expect(profile.draft.agentChoices.mode).toBe('plan')
    expect(profile.selection.agentOptionValue('mode')).toBe('plan')
    profile.selection.setAgentOption('mode', agentDefault)
    expect(profile.draft.agentChoices).toEqual({})
  })

  test('goes back to the agent’s effort when another model is chosen, and keeps the mode', async () => {
    const profile = editor()
    await profile.choose('acp:claude-code')
    await profile.answer(withChoices)
    profile.selection.setAgentOption('thought_level', 'max')
    profile.selection.setAgentOption('mode', 'plan')
    profile.pick('Opus')
    expect(profile.draft.agentChoices.thought_level).toBeUndefined()
    expect(profile.draft.agentChoices.mode).toBe('plan')
  })

  test('offers none for a custom model, whose options are never read', async () => {
    const profile = editor()
    await profile.choose('acp:claude-code')
    await profile.answer(withChoices)
    profile.pick('Custom model…')
    expect(profile.selection.agentOptionControls.value).toEqual([])
  })

  test('keeps a saved value the model no longer offers, so it can be cleared', async () => {
    const profile = editor({
      providerID: 'acp:claude-code',
      agentChoices: { thought_level: 'ultra' }
    })
    await profile.answer({ ...claudeCode, choices: { '': {} } })
    const [effort] = profile.selection.agentOptionControls.value
    const [agentDefault, ...saved] = effort.options
    expect(saved.map((option) => option.value)).toEqual(['ultra'])
    expect(profile.selection.agentOptionValue('thought_level')).toBe('ultra')
    profile.selection.setAgentOption('thought_level', agentDefault.value)
    expect(profile.draft.agentChoices.thought_level).toBeUndefined()
  })

  test('offers nothing while the model’s options are unknown or the model has none', async () => {
    const profile = editor()
    await profile.choose('acp:claude-code')
    await profile.answer(claudeCode)
    expect(profile.selection.agentOptionControls.value).toEqual([])
  })
})
