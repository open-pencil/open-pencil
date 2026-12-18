import { computed, type Ref } from 'vue'

import { aiModelSettings } from '@/app/ai/models'
import { useSettingsFeedback } from '@/app/settings/validation/use'

import { modelProfileSchema, type ModelProfileValidationMessages } from './schema'
import type { useModelProfileEditor } from './use'

export function useModelProfileFeedback(
  profile: ReturnType<typeof useModelProfileEditor>,
  keyInput: Readonly<Ref<string>>,
  messages: Readonly<Ref<ModelProfileValidationMessages>>
) {
  const providerKind = computed(() => {
    if (profile.isACP.value) return 'acp'
    if (profile.isCloud.value) return 'cloud'
    return profile.isHarness.value ? 'harness' : 'api'
  })
  const values = computed(() => ({
    name: profile.draft.name,
    modelID: profile.draft.modelID,
    customModelID: profile.draft.customModelID,
    baseURL: profile.draft.customBaseURL,
    credential: Boolean(keyInput.value.trim() || profile.hasExistingKey.value),
    cloudWorkspace: profile.draft.cloudWorkspaceId ?? '',
    tools: (profile.knownModel.value
      ? profile.knownCapabilities.value
      : profile.draft.capabilities
    ).includes('tools')
  }))
  return useSettingsFeedback(values, (intent) =>
    modelProfileSchema(
      {
        customModel: profile.customModelSelected.value,
        intent,
        providerKind: providerKind.value,
        supportsCustomBaseURL: Boolean(profile.providerDef.value.supportsCustomBaseURL),
        design: profile.draft.profileId === aiModelSettings.value.assignments.design
      },
      messages.value
    )
  )
}
