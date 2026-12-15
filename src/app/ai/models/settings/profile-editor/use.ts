import { tryOnScopeDispose } from '@vueuse/core'
import { isEqual } from 'es-toolkit'
import { computed, reactive, ref, toRaw, watch } from 'vue'
import type { Ref } from 'vue'

import type { AIProviderID } from '@open-pencil/core/constants'

import { apiKeyStatus, refreshAIProviderStatus } from '@/app/ai/chat/storage'
import {
  canRemoveModelProfile,
  createModelProfileDraft,
  designModelConnection,
  modelConnectionUsageCount,
  modelProfile,
  removeModelProfile,
  saveModelProfileDraft,
  setModelConnectionAPIKey
} from '@/app/ai/models'
import { takeOverDesignAgent } from '@/app/ai/models/settings/assignments'
import { useModelConnectionStates } from '@/app/ai/models/settings/status'
import { settingsErrorMessage } from '@/app/settings/credentials/errors'
import type { SettingsSaveResult } from '@/app/settings/save-result'

import { useProfileConnection } from './connection'
import { useProfileModelSelection, type ProfileSelectionLabels } from './selection'

interface ProfileEditorOptions {
  profileId?: string
  keyInput: Ref<string>
  labels: Readonly<Ref<ProfileSelectionLabels>>
}

export function useModelProfileEditor({ profileId, keyInput, labels: ai }: ProfileEditorOptions) {
  const draft = reactive(createModelProfileDraft(profileId))
  // The Design agent's connection as the model list reads it: an agent must be installed and
  // signed in, a key-based model must have its key.
  const designCredential = computed(() => {
    const connection = designModelConnection.value
    return connection ? { [connection.id]: apiKeyStatus.value } : {}
  })
  const connectionStates = useModelConnectionStates(designCredential)
  /** Whether the Design agent's model, as assigned now, can run. */
  async function designRuns(): Promise<boolean> {
    // The key status describes the Design agent's connection, which a takeover changes.
    await refreshAIProviderStatus()
    await connectionStates.refresh()
    const connection = designModelConnection.value
    if (!connection) return false
    const state = connectionStates.connectionState(connection.id, connection.providerID)
    return state === 'connected' || state === 'installed'
  }

  const selection = useProfileModelSelection(draft, ai)
  const {
    providerDef,
    isACP,
    isHarness,
    isCloud,
    cloudWorkspaces,
    cloudState,
    retryCloud,
    supportsThinking,
    providerDisplayName,
    modelOptions,
    selectedModelValue,
    knownModel,
    knownCapabilities,
    outputTokenRecommendation,
    modelDisplayName,
    toolsEnabled,
    visionEnabled,
    applyKnownModelMetadata
  } = selection

  const saveError = ref<string | null>(null)
  const saveResult = ref<SettingsSaveResult | null>(null)
  const busy = ref(false)
  /** What the draft was when the editor opened, which unsaved changes are measured against. */
  const baseline = structuredClone(toRaw(draft))
  tryOnScopeDispose(() => {
    keyInput.value = ''
  })

  const {
    connectionTestStatus,
    connectionTestReason,
    hasExistingKey,
    resetConnectionTest,
    refreshKeyStatus,
    keyCleared,
    clearKey: stageKeyRemoval,
    testConnection
  } = useProfileConnection({ draft, keyInput })

  const dirty = computed(
    () => !isEqual(draft, baseline) || keyInput.value.length > 0 || keyCleared.value
  )

  const canDelete = computed(() => (profileId ? canRemoveModelProfile(profileId) : false))

  function updateProvider(id: AIProviderID) {
    selection.updateProvider(id)
    keyCleared.value = false
    keyInput.value = ''
    resetConnectionTest()
    void refreshKeyStatus()
  }

  function updateModel(id: string) {
    selection.updateModel(id)
    resetConnectionTest()
  }

  function clearKey() {
    if (busy.value) return
    saveError.value = null
    stageKeyRemoval()
  }

  async function save(): Promise<SettingsSaveResult> {
    if (busy.value) return 'failed'
    busy.value = true
    saveError.value = null
    saveResult.value = null
    let persisted = false

    try {
      applyKnownModelMetadata()
      if (!draft.name.trim()) draft.name = modelDisplayName.value || providerDisplayName.value
      const profile = saveModelProfileDraft(draft)
      persisted = true
      // A credential failure must not create another profile on retry.
      draft.profileId = profile.id
      draft.sourceConnectionId = profile.connectionId
      if (keyInput.value.trim() || keyCleared.value) {
        await setModelConnectionAPIKey(profile.connectionId, keyInput.value)
        await refreshAIProviderStatus()
        keyInput.value = ''
      }
      // An editor opened to add a model stays one through a retried save, which already has an id.
      if (!profileId) await takeOverDesignAgent(profile, designRuns)
      saveResult.value = 'saved'
      return 'saved'
    } catch (reason) {
      saveError.value = settingsErrorMessage(reason)
      saveResult.value = persisted ? 'partial' : 'failed'
      return saveResult.value
    } finally {
      busy.value = false
    }
  }

  async function remove(): Promise<boolean> {
    if (!profileId || busy.value || !canRemoveModelProfile(profileId)) return false
    busy.value = true
    saveError.value = null
    try {
      const profile = modelProfile(profileId)
      if (profile && modelConnectionUsageCount(profile.connectionId) === 1) {
        await setModelConnectionAPIKey(profile.connectionId, '')
      }
      removeModelProfile(profileId)
      await refreshAIProviderStatus()
      return modelProfile(profileId) === null
    } catch (reason) {
      saveError.value = settingsErrorMessage(reason)
      return false
    } finally {
      busy.value = false
    }
  }

  watch(
    () => [
      draft.customBaseURL,
      draft.customModelID,
      draft.customAPIType,
      draft.modelID,
      draft.cloudWorkspaceId
    ],
    resetConnectionTest
  )

  void refreshKeyStatus()

  return {
    draft,
    dirty,
    busy,
    providerDef,
    isACP,
    isHarness,
    isCloud,
    cloudWorkspaces,
    cloudState,
    retryCloud,
    agentModelState: selection.agentModelState,
    retryAgentModels: selection.retryAgentModels,
    supportsThinking,
    agentOptionControls: selection.agentOptionControls,
    agentOptionValue: selection.agentOptionValue,
    setAgentOption: selection.setAgentOption,
    providerDisplayName,
    modelOptions,
    selectedModelValue,
    customModelSelected: selection.customModelSelected,
    supportsCustomModel: selection.supportsCustomModel,
    knownModel,
    knownCapabilities,
    outputTokenRecommendation,
    modelDisplayName,
    hasExistingKey,
    canDelete,
    toolsEnabled,
    visionEnabled,
    connectionTestStatus,
    connectionTestReason,
    saveError,
    saveResult,
    updateProvider,
    updateModel,
    save,
    clearKey,
    testConnection,
    remove
  }
}
