import { describe, expect, test } from 'bun:test'

import {
  uncoveredGoals,
  planOnboarding,
  roleChoiceKey,
  roleOptions,
  type OnboardingAnswers,
  usableCurrentModels
} from '@/app/ai/models/settings/onboarding/plan'

import { defaultModel, recommendedRoles } from '#tests/helpers/ai/model-catalog'

const desktop = { agentsAvailable: true }
const browser = { agentsAvailable: false }
/** A sandboxed desktop package: no host processes, but subscription sign-in still works. */
const sandboxed = { agentsAvailable: false, subscriptionsAvailable: true }

function answers(overrides: Partial<OnboardingAnswers>): OnboardingAnswers {
  return { goals: ['design'], access: [], spending: 'existing', ...overrides }
}

describe('planOnboarding', () => {
  test('a sandboxed package keeps the ChatGPT subscription but not agents', () => {
    const plan = planOnboarding(answers({ access: ['acp:codex', 'chatgpt'] }), sandboxed)
    expect(plan.design).toMatchObject({ providerID: 'chatgpt', modelID: defaultModel('chatgpt') })
    expect(plan.connections).toEqual(['chatgpt'])
  })

  test('uses an agent the person already has for design', () => {
    const plan = planOnboarding(answers({ access: ['acp:codex'] }), desktop)
    expect(plan.design).toMatchObject({ providerID: 'acp:codex', modelID: '' })
    expect(plan.connections).toEqual(['acp:codex'])
  })

  test('runs design and review on Pi and takes vision from an API account', () => {
    const plan = planOnboarding(
      answers({ goals: ['design', 'vision'], access: ['harness:pi', 'openai'] }),
      desktop
    )
    expect(plan.design).toMatchObject({ providerID: 'harness:pi', modelID: '' })
    expect(plan.vision).toMatchObject({ providerID: 'openai' })
    expect(plan.review).toBe('design')
    expect(plan.connections).toEqual(['harness:pi', 'openai'])
  })

  test('ignores agents outside the desktop app', () => {
    const plan = planOnboarding(answers({ access: ['acp:claude-code', 'openai'] }), browser)
    expect(plan.design).toMatchObject({ providerID: 'openai', modelID: defaultModel('openai') })
  })

  test('prefers a ChatGPT plan over an API account for every role', () => {
    const plan = planOnboarding(
      answers({ goals: ['design', 'vision'], access: ['openai', 'chatgpt'] }),
      desktop
    )
    expect(plan.design).toMatchObject({ providerID: 'chatgpt', modelID: defaultModel('chatgpt') })
    expect(plan.vision).toBe('design')
    expect(plan.connections).toEqual(['chatgpt', 'openai'])
  })

  test('takes visual review from a ChatGPT plan when design runs on an agent', () => {
    const plan = planOnboarding(
      answers({ goals: ['design', 'vision'], access: ['acp:claude-code', 'chatgpt', 'openai'] }),
      desktop
    )
    expect(plan.vision).toMatchObject({ providerID: 'chatgpt' })
  })

  test('connects a selected ChatGPT plan that no planned model needs', () => {
    const plan = planOnboarding(answers({ access: ['acp:claude-code', 'chatgpt'] }), desktop)
    expect(plan.design).toMatchObject({ providerID: 'acp:claude-code' })
    expect(plan.connections).toEqual(['acp:claude-code', 'chatgpt'])
    expect(roleOptions('design', plan, []).map(roleChoiceKey)).toContain(
      `chatgpt::${defaultModel('chatgpt')}`
    )
  })

  test('ignores ChatGPT sign-in outside the desktop app', () => {
    const plan = planOnboarding(answers({ access: ['chatgpt', 'openai'] }), browser)
    expect(plan.design).toMatchObject({ providerID: 'openai' })
  })

  test('offers OpenCode Go only in the desktop app, which reaches it without CORS', () => {
    const access: OnboardingAnswers['access'] = ['opencode-go', 'openai']
    expect(planOnboarding(answers({ access }), browser).design).toMatchObject({
      providerID: 'openai'
    })
    expect(planOnboarding(answers({ access }), sandboxed).design).toMatchObject({
      providerID: 'openai'
    })
    expect(planOnboarding(answers({ access: ['opencode-go'] }), sandboxed).design).toMatchObject({
      providerID: 'opencode-go',
      modelID: defaultModel('opencode-go')
    })
  })

  test('reuses a vision-capable design model for visual review', () => {
    const plan = planOnboarding(
      answers({ goals: ['design', 'vision'], access: ['anthropic'] }),
      desktop
    )
    expect(plan.design).toMatchObject({
      providerID: 'anthropic',
      modelID: defaultModel('anthropic')
    })
    expect(plan.vision).toBe('design')
    expect(plan.connections).toEqual(['anthropic'])
  })

  test('takes visual review from an API account when design runs on an agent', () => {
    const plan = planOnboarding(
      answers({ goals: ['design', 'vision'], access: ['acp:claude-code', 'google'] }),
      desktop
    )
    expect(plan.design).toMatchObject({ providerID: 'acp:claude-code' })
    expect(plan.vision).toMatchObject({ providerID: 'google', modelID: defaultModel('google') })
    expect(plan.connections).toEqual(['acp:claude-code', 'google'])
  })

  test('leaves visual review unassigned without pay-as-you-go access', () => {
    const plan = planOnboarding(
      answers({ goals: ['design', 'vision'], access: ['acp:codex'] }),
      desktop
    )
    expect(plan.vision).toBeNull()
    expect(plan.connections).toEqual(['acp:codex'])
  })

  test('sends images to an agent designing that reads them', () => {
    const reads = { ...desktop, agentImages: { 'acp:codex': true } }
    const plan = planOnboarding(
      answers({ goals: ['design', 'vision'], access: ['acp:codex'], spending: 'metered' }),
      reads
    )
    expect(plan.design).toMatchObject({
      providerID: 'acp:codex',
      capabilities: ['tools', 'vision']
    })
    expect(plan.vision).toBe('design')
    expect(plan.connections).toEqual(['acp:codex'])
    // An agent that said it reads no images, and Pi, whose turns carry none, still take none.
    const refuses = { ...desktop, agentImages: { 'acp:codex': false, 'harness:pi': true } }
    for (const access of [['acp:codex'], ['harness:pi']] as const) {
      expect(
        planOnboarding(answers({ goals: ['design', 'vision'], access: [...access] }), refuses)
          .vision
      ).toBeNull()
    }
  })

  test('takes visual review from an agent that reads images when nothing else does', () => {
    const plan = planOnboarding(
      answers({ goals: ['design', 'vision'], access: ['harness:pi', 'acp:claude-code'] }),
      { ...desktop, agentImages: { 'acp:claude-code': true } }
    )
    expect(plan.design).toMatchObject({ providerID: 'acp:claude-code' })
    expect(plan.vision).toBe('design')
  })

  test('turns on image input for a configured agent design model that reads images', () => {
    const codex = {
      providerID: 'acp:codex' as const,
      modelID: '',
      name: 'Codex',
      capabilities: ['tools' as const],
      profileId: 'model-codex' as const
    }
    const current = { configured: true, design: codex, vision: null, review: null, fast: null }
    const options = { ...desktop, current, agentImages: { 'acp:codex': true } }
    const plan = planOnboarding(
      answers({ goals: ['design', 'vision'], access: ['acp:codex'] }),
      options
    )
    expect(plan.design).toMatchObject({
      profileId: 'model-codex',
      capabilities: ['tools', 'vision']
    })
    expect(plan.vision).toBe('design')
    expect(roleOptions('vision', plan, [codex])).toContain('design')
    // Without visual review asked for, the profile is left as it is.
    expect(planOnboarding(answers({ access: ['acp:codex'] }), options).design).toBe(codex)
  })

  test('recommends OpenRouter when pay-as-you-go is allowed and nothing else covers a role', () => {
    const plan = planOnboarding(
      answers({ goals: ['design', 'vision'], access: ['acp:codex'], spending: 'metered' }),
      desktop
    )
    expect(plan.vision).toMatchObject({ providerID: 'openrouter' })
    expect(planOnboarding(answers({ spending: 'metered' }), browser).design).toMatchObject({
      providerID: 'openrouter',
      modelID: defaultModel('openrouter')
    })
  })

  test('proposes nothing when no access is selected and spending is not allowed', () => {
    const plan = planOnboarding(answers({ goals: ['design', 'vision'] }), desktop)
    expect(plan).toEqual({ design: null, vision: null, review: null, fast: null, connections: [] })
  })

  test('uses a server with a model it names itself and no assumed vision', () => {
    const plan = planOnboarding(
      answers({ goals: ['design', 'vision'], access: ['openai-compatible'] }),
      desktop
    )
    expect(plan.design).toMatchObject({ providerID: 'openai-compatible', modelID: '' })
    expect(plan.vision).toBeNull()
    // With no Fast model to recommend, Fast tasks take the server's model rather than turn off.
    expect(plan.fast).toMatchObject({ providerID: 'openai-compatible' })
  })

  test('plans only the roles that were asked for', () => {
    const plan = planOnboarding(answers({ goals: ['vision'], access: ['openai'] }), desktop)
    expect(plan.design).toBeNull()
    expect(plan.vision).toMatchObject({ providerID: 'openai' })
  })
})

describe('planOnboarding with configured models', () => {
  const opus = {
    providerID: 'anthropic' as const,
    modelID: 'claude-opus-5',
    name: 'Claude Opus 5',
    capabilities: ['tools' as const, 'vision' as const],
    profileId: 'model-opus' as const
  }
  const zai = {
    providerID: 'zai' as const,
    modelID: 'glm-5v-turbo',
    name: 'GLM-5V-Turbo',
    capabilities: ['tools' as const, 'vision' as const],
    profileId: 'model-glm' as const
  }

  const codex = {
    providerID: 'acp:codex' as const,
    modelID: '',
    name: 'Codex',
    capabilities: [],
    profileId: 'model-codex' as const
  }

  test('does not keep a configured agent design model where agents cannot run', () => {
    const current = { configured: true, design: codex, vision: null, review: null, fast: null }
    // Not asked about design: the agent is still dropped, so setup cannot finish on it.
    const kept = planOnboarding(answers({ goals: ['vision'], access: [] }), { ...browser, current })
    expect(kept.design).toBeNull()
    // Asked about design with another account: that account takes the role.
    const replaced = planOnboarding(answers({ access: ['openai'] }), { ...browser, current })
    expect(replaced.design).toMatchObject({ providerID: 'openai' })
  })

  test('drops configured models this app cannot run, and only those', () => {
    const current = { configured: true, design: codex, vision: opus, review: null, fast: null }
    expect(usableCurrentModels(current, browser)).toEqual({ ...current, design: null })
    expect(usableCurrentModels(current, desktop)).toEqual(current)
  })

  test('plans review and fast again for a subscription the browser cannot use', () => {
    const chatgpt = {
      providerID: 'chatgpt' as const,
      modelID: defaultModel('chatgpt'),
      name: 'ChatGPT',
      capabilities: ['tools' as const],
      profileId: 'model-chatgpt' as const
    }
    // A configured none stays none; an unusable model is planned like an unconfigured role.
    const current = { configured: true, design: opus, vision: null, review: chatgpt, fast: null }
    const plan = planOnboarding(answers({ access: ['anthropic'] }), { ...browser, current })
    expect(plan.review).toBe('design')
    expect(plan.fast).toBeNull()
  })

  test('keeps a configured design model while its access is still selected', () => {
    const plan = planOnboarding(answers({ access: ['anthropic'] }), {
      ...desktop,
      current: { configured: true, design: opus, vision: null, review: null, fast: null }
    })
    expect(plan.design).toBe(opus)
    expect(plan.connections).toEqual([])
  })

  test('connects a selected agent beside a configured design model it does not replace', () => {
    const plan = planOnboarding(answers({ access: ['anthropic', 'acp:claude-code'] }), {
      ...desktop,
      current: { configured: true, design: opus, vision: null, review: null, fast: null }
    })
    expect(plan.design).toBe(opus)
    expect(plan.connections).toEqual(['acp:claude-code'])
    expect(roleOptions('design', plan, [opus]).map(roleChoiceKey)).toContain('acp:claude-code::')
  })

  test('replaces a configured design model whose access was deselected', () => {
    const plan = planOnboarding(answers({ access: ['openai'] }), {
      ...desktop,
      current: { configured: true, design: opus, vision: null, review: null, fast: null }
    })
    expect(plan.design).toMatchObject({ providerID: 'openai' })
    expect(plan.design?.profileId).toBeUndefined()
  })

  test('keeps models from providers onboarding does not offer', () => {
    const plan = planOnboarding(
      answers({ goals: ['design', 'vision'], access: ['openai-compatible'] }),
      {
        ...desktop,
        current: { configured: true, design: null, vision: zai, review: null, fast: null }
      }
    )
    expect(plan.vision).toBe(zai)
    expect(plan.connections).toEqual(['openai-compatible'])
  })

  test('keeps a configured vision model when nothing new covers visual review', () => {
    const plan = planOnboarding(answers({ goals: ['design', 'vision'], access: ['acp:codex'] }), {
      ...desktop,
      current: {
        configured: true,
        design: null,
        vision: { ...opus, profileId: 'model-opus' },
        review: null,
        fast: null
      }
    })
    expect(plan.design).toMatchObject({ providerID: 'acp:codex' })
    expect(plan.vision).toMatchObject({ profileId: 'model-opus' })
  })
})

describe('planOnboarding for review and fast work', () => {
  test('gives review and fast work the models the provider recommends for them', () => {
    const plan = planOnboarding(answers({ access: ['openrouter'] }), desktop)
    const roles = recommendedRoles('openrouter')
    expect(plan.review).toMatchObject({ providerID: 'openrouter', modelID: roles.review })
    expect(plan.fast).toMatchObject({ providerID: 'openrouter', modelID: roles.fast })
    // A provider whose design model reads no images reviews with the one it recommends, which does.
    expect(planOnboarding(answers({ access: ['deepseek'] }), desktop).review).toMatchObject({
      modelID: recommendedRoles('deepseek').review
    })
  })

  test('gives fast work its recommended model even when it is the design model', () => {
    // Fast tasks run only with a model of their own, so following Design would turn them off.
    const roles = recommendedRoles('openrouter')
    const fast = roles.fast
    roles.fast = roles.design
    try {
      const plan = planOnboarding(answers({ access: ['openrouter'] }), desktop)
      expect(plan.fast).toMatchObject({ providerID: 'openrouter', modelID: roles.design })
    } finally {
      roles.fast = fast
    }
  })

  test('lets review and fast work follow an agent design model', () => {
    const plan = planOnboarding(
      answers({ goals: ['design', 'vision'], access: ['acp:codex', 'openai'] }),
      desktop
    )
    expect(plan.vision).toMatchObject({ providerID: 'openai', modelID: defaultModel('openai') })
    expect(plan.review).toBe('design')
    expect(plan.fast).toBe('design')
    expect(planOnboarding(answers({ access: ['acp:codex'] }), desktop)).toMatchObject({
      review: 'design',
      fast: 'design'
    })
  })

  test('keeps a configured agent for review and fast work', () => {
    const claude = {
      providerID: 'acp:claude-code' as const,
      modelID: '',
      name: 'Claude Code',
      capabilities: ['tools' as const],
      profileId: 'model-claude' as const
    }
    const plan = planOnboarding(answers({ access: ['openrouter'] }), {
      ...desktop,
      current: { configured: true, design: null, vision: null, review: claude, fast: claude }
    })
    expect(plan.review).toBe(claude)
    expect(plan.fast).toBe(claude)
  })

  test('keeps configured review and fast choices, including none', () => {
    const plan = planOnboarding(answers({ access: ['openrouter'] }), {
      ...desktop,
      current: { configured: true, design: null, vision: null, review: null, fast: 'design' }
    })
    expect(plan.review).toBeNull()
    expect(plan.fast).toBe('design')
  })
})

describe('roleOptions', () => {
  const plan = planOnboarding(
    answers({ goals: ['design', 'vision'], access: ['acp:claude-code', 'openrouter'] }),
    desktop
  )

  test('offers an agent for every role that does not need image input', () => {
    for (const role of ['design', 'review', 'fast'] as const) {
      expect(roleOptions(role, plan, []).map(roleChoiceKey)).toContain('acp:claude-code::')
    }
    expect(roleOptions('vision', plan, []).map(roleChoiceKey)).not.toContain('acp:claude-code::')
  })

  test('offers an agent for vision once it said it reads images', () => {
    const images = { 'acp:claude-code': true }
    expect(roleOptions('vision', plan, [], images).map(roleChoiceKey)).toContain(
      'acp:claude-code::'
    )
  })

  test('offers only image-capable models for vision and none instead of an agent design', () => {
    const vision = roleOptions('vision', plan, [])
    expect(vision).toContain(null)
    expect(vision).not.toContain('design')
    for (const option of vision) {
      if (option && option !== 'design') expect(option.capabilities).toContain('vision')
    }
  })

  test('offers same as design when the design model can take the role', () => {
    const api = planOnboarding(answers({ access: ['openrouter'] }), desktop)
    expect(roleOptions('fast', api, []).slice(0, 2)).toEqual(['design', null])
  })
})

describe('uncoveredGoals', () => {
  test('lists requested goals the selected access cannot cover', () => {
    expect(
      uncoveredGoals(answers({ goals: ['design', 'vision'], access: ['acp:codex'] }), desktop)
    ).toEqual(['vision'])
    expect(uncoveredGoals(answers({ goals: ['design'] }), desktop)).toEqual(['design'])
  })

  test('ignores the pay-as-you-go choice, which is how setup offers to fill the gap', () => {
    const metered = answers({
      goals: ['design', 'vision'],
      access: ['acp:codex'],
      spending: 'metered'
    })
    expect(uncoveredGoals(metered, desktop)).toEqual(['vision'])
    expect(planOnboarding(metered, desktop).vision).toMatchObject({ providerID: 'openrouter' })
  })
})

describe('server vision', () => {
  test('covers visual review with a server whose model reads images', () => {
    const plan = planOnboarding(
      answers({ goals: ['design', 'vision'], access: ['openai-compatible'], serverVision: true }),
      desktop
    )
    expect(plan.design).toMatchObject({ capabilities: ['tools', 'vision'] })
    expect(plan.vision).toBe('design')
  })

  test('prefers the local server for vision behind an agent', () => {
    const plan = planOnboarding(
      answers({
        goals: ['design', 'vision'],
        access: ['acp:codex', 'openai', 'openai-compatible'],
        serverVision: true
      }),
      desktop
    )
    expect(plan.vision).toMatchObject({ providerID: 'openai-compatible' })
  })
})
