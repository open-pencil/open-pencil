import { computed, ref, type ComputedRef, type Ref } from 'vue'

import { AI_MODEL_ROLES, type AIModelRole } from '@/app/ai/models/types'

import {
  type AgentImageInput,
  planConnections,
  roleChoiceKey,
  roleOptions,
  type OnboardingPlan,
  type PlannedModel,
  type PlannedRole
} from './plan'

/** The person's model choices per role on top of the recommended plan. */
export function useOnboardingRoles(
  recommended: ComputedRef<OnboardingPlan>,
  configured: PlannedModel[],
  agentImages: Readonly<Ref<AgentImageInput>>
) {
  const choices = ref<Partial<Record<AIModelRole, string>>>({})

  function chosenDesign(): PlannedModel | null {
    const design = chosen('design')
    return design === 'design' ? null : design
  }

  /** Other roles follow the Design model the person chose, not the recommended one. */
  function options(role: AIModelRole): PlannedRole[] {
    const plan =
      role === 'design' ? recommended.value : { ...recommended.value, design: chosenDesign() }
    return roleOptions(role, plan, configured, agentImages.value)
  }

  function chosen(role: AIModelRole): PlannedRole {
    const key = choices.value[role]
    const option =
      key === undefined
        ? undefined
        : options(role).find((candidate) => roleChoiceKey(candidate) === key)
    if (option !== undefined) return option
    const recommendation = recommended.value[role]
    // A role recommended to follow Design takes nothing once Design is a model it cannot follow,
    // as Vision cannot follow one that reads no images.
    if (role !== 'design' && recommendation === 'design' && !options(role).includes('design')) {
      return null
    }
    return recommendation
  }

  /** The recommended plan with the person's choices applied; choices that no longer fit are dropped. */
  const plan = computed<OnboardingPlan>(() => {
    const roles = {
      design: chosenDesign(),
      vision: chosen('vision'),
      review: chosen('review'),
      fast: chosen('fast')
    }
    return { ...roles, connections: planConnections(roles) }
  })

  const isRecommended = computed(() =>
    AI_MODEL_ROLES.every(
      (role) => roleChoiceKey(plan.value[role]) === roleChoiceKey(recommended.value[role])
    )
  )

  function choose(role: AIModelRole, key: string): void {
    choices.value = { ...choices.value, [role]: key }
  }

  function useRecommended(): void {
    choices.value = {}
  }

  return { plan, options, choose, useRecommended, isRecommended }
}
