import { describe, expect, test } from 'bun:test'

import { computed, ref } from 'vue'

import { planOnboarding, roleChoiceKey } from '@/app/ai/models/settings/onboarding/plan'
import { useOnboardingRoles } from '@/app/ai/models/settings/onboarding/roles'

const agentImages = ref({ 'acp:claude-code': true })
const recommended = computed(() =>
  planOnboarding(
    {
      goals: ['design', 'vision'],
      access: ['acp:claude-code', 'harness:pi'],
      spending: 'existing'
    },
    { agentsAvailable: true, agentImages: agentImages.value }
  )
)

describe('useOnboardingRoles', () => {
  test('stops Vision following a chosen Design model that reads no images', () => {
    const roles = useOnboardingRoles(recommended, [], agentImages)
    expect(roles.plan.value.vision).toBe('design')

    const pi = roles.options('design').find((model) => roleChoiceKey(model) === 'harness:pi::')
    if (!pi) throw new Error('Pi is not offered for Design')
    roles.choose('design', roleChoiceKey(pi))

    expect(roles.plan.value.design).toMatchObject({ providerID: 'harness:pi' })
    expect(roles.plan.value.vision).toBeNull()
    expect(roles.options('vision')).not.toContain('design')
    // Review and fast work can still follow it.
    expect(roles.options('review')).toContain('design')
  })
})
