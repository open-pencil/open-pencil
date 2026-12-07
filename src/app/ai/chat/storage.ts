import { isEqual } from 'es-toolkit'
import { computed, ref, watch } from 'vue'

import { providerKind } from '@open-pencil/core/constants'

import { refreshGenerators } from '@/app/ai/generation'
import { refreshImageGenerationProvider } from '@/app/ai/generation/chatgpt-image'
import { refreshImageGenerationAvailability } from '@/app/ai/generation/chatgpt-image/availability'
import {
  aiModelSettings,
  designCustomAPIType,
  designCustomBaseURL,
  designCustomModelID,
  designMaxOutputTokens,
  designModelConnection,
  designModelID,
  designProviderDefinition,
  designProviderID,
  modelConnectionCredentialRef,
  modelCredentialRefreshedRevision,
  modelCredentialRevision
} from '@/app/ai/models'
import { OPENPENCIL_AI_PROVIDER } from '@/app/ai/providers/openpencil/provider'
import { refreshWebSearchProvider } from '@/app/ai/search'
import { enabledSkills } from '@/app/ai/skills/library'
import { cloudAIAvailable } from '@/app/cloud/integration'
import { nativeCredentialAccessRecovered } from '@/app/settings/credentials/access-state'
import { appCredentialServices, browserCredentialsRemembered } from '@/app/settings/credentials/app'
import {
  credentialPersistenceRevision,
  exaKeyStatus,
  refreshMediaCredentials
} from '@/app/settings/credentials/media'
import {
  hasLegacyCredential,
  initializeCredentialMigration
} from '@/app/settings/credentials/migration'
import type { CredentialRef, CredentialStatus } from '@/app/settings/credentials/types'
import { canRunHostProcesses } from '@/app/tauri/capabilities'

export const providerID = designProviderID
export const modelID = designModelID
export const customBaseURL = designCustomBaseURL
export const customModelID = designCustomModelID
export const customAPIType = designCustomAPIType
export const maxOutputTokens = designMaxOutputTokens
export const providerDef = designProviderDefinition

export const apiKeyStatus = ref<CredentialStatus>('missing')
const credentialRevision = ref(0)

export const isACPProvider = computed(() => providerKind(providerID.value) === 'acp')
export const isHarnessProvider = computed(() => providerKind(providerID.value) === 'harness')
export const isAgentProvider = computed(() => isACPProvider.value || isHarnessProvider.value)

export const isConfigured = computed(() => {
  if (isACPProvider.value) return canRunHostProcesses()
  // Pi can use the CLI's own sign-in, so a key is optional.
  if (isHarnessProvider.value) return canRunHostProcesses()
  // Cloud's AI service needs no key: the Home server's sign-in and a workspace stand in for one.
  if (providerID.value === OPENPENCIL_AI_PROVIDER) {
    return cloudAIAvailable.value && Boolean(designModelConnection.value?.cloudWorkspaceId)
  }
  if (apiKeyStatus.value !== 'configured') return false
  const needsBaseURL =
    providerID.value === 'openai-compatible' || providerID.value === 'anthropic-compatible'
  return !needsBaseURL || Boolean(customBaseURL.value)
})

async function refreshStatus(reference: CredentialRef): Promise<CredentialStatus> {
  // A key the store cannot read is reported as unavailable rather than rejecting startup.
  const status = await appCredentialServices.manager
    .status(reference)
    .catch((): CredentialStatus => 'unavailable')
  return status === 'missing' && hasLegacyCredential(reference) ? 'configured' : status
}

function designCredentialReference(): CredentialRef | null {
  const connection = designModelConnection.value
  if (!connection || providerKind(connection.providerID) === 'acp') return null
  return modelConnectionCredentialRef(connection)
}

export async function refreshAIProviderStatus(): Promise<void> {
  const reference = designCredentialReference()
  const status = reference ? await refreshStatus(reference) : 'missing'
  // A connection chosen while the lookup ran owns the status now.
  if (isEqual(designCredentialReference(), reference)) apiKeyStatus.value = status
}

// Startup checks metadata only. Secret migration/resolution belongs to explicit provider use.
export const credentialsReady = Promise.all([
  refreshAIProviderStatus(),
  refreshMediaCredentials()
]).then(() => undefined)

export async function resolveAPIKey(): Promise<string | null> {
  await credentialsReady
  await initializeCredentialMigration()
  const reference = designCredentialReference()
  return reference ? appCredentialServices.resolver.resolve(reference) : null
}

export async function setAPIKey(key: string): Promise<void> {
  const reference = designCredentialReference()
  if (!reference) return
  // Migrate first so clearing also removes a value that only exists in legacy storage.
  await initializeCredentialMigration()
  const value = key.trim()
  if (value) await appCredentialServices.manager.set(reference, value)
  else await appCredentialServices.manager.clear(reference)
  apiKeyStatus.value = await refreshStatus(reference)
  credentialRevision.value++
}

export { browserCredentialsRemembered }

/**
 * Marks the chats' transports out of date when what they read changes: `transport` for every
 * chat, `harness` for what Pi reads only when its session starts.
 */
export function registerAIChatEffects(mark: { transport: () => void; harness: () => void }) {
  const markTransportDirty = mark.transport
  watch(
    () => designModelConnection.value?.id,
    () => {
      void refreshAIProviderStatus()
      markTransportDirty()
    }
  )
  watch(modelID, markTransportDirty)
  watch(customModelID, markTransportDirty)
  watch(customAPIType, markTransportDirty)
  watch(customBaseURL, markTransportDirty)
  watch(maxOutputTokens, markTransportDirty)
  // Signing in or out of the Home server makes Cloud's AI service available or not.
  watch(cloudAIAvailable, markTransportDirty)
  watch(credentialPersistenceRevision, () => {
    void refreshAIProviderStatus()
    markTransportDirty()
  })
  watch(credentialRevision, markTransportDirty)
  // Pi gets the skills when its session starts; the built-in chat reads them per message, and an
  // ACP agent keeps its own, so only Pi's chats start again.
  watch(
    () =>
      enabledSkills.value
        .filter((skill) => skill.modelInvocable)
        .map((skill) =>
          [skill.name, skill.location, skill.description, skill.instructions, ...skill.files].join(
            '\n'
          )
        )
        .join('\0'),
    mark.harness
  )
  // A key saved in Settings; the chat reads it when it builds its transport.
  watch(modelCredentialRevision, () => {
    void refreshAIProviderStatus()
    markTransportDirty()
  })
  // `search_web` follows the saved Exa key and the Design model's Cloud workspace, and image and
  // vector generation the workspace alone, for the chat and for agents reaching OpenPencil's tools.
  watch(
    () =>
      [
        exaKeyStatus.value,
        cloudAIAvailable.value,
        designModelConnection.value?.providerID,
        designModelConnection.value?.cloudWorkspaceId
      ] as const,
    () => {
      const connection = designModelConnection.value ?? null
      void refreshWebSearchProvider(connection)
      void refreshGenerators(connection)
    },
    { immediate: true }
  )
  // `generate_image_with_chatgpt` follows the Design model's ChatGPT sign-in, which Settings may
  // change, and is read again once a native store that refused it gives access.
  watch(
    () =>
      [
        designModelConnection.value?.id,
        designModelConnection.value?.providerID,
        modelCredentialRevision.value,
        nativeCredentialAccessRecovered.value
      ] as const,
    () => void refreshImageGenerationProvider(designModelConnection.value ?? null),
    { immediate: true }
  )
  // The views of the capability read every ChatGPT connection's sign-in, whichever role it has,
  // and again when a refresh of one changes its plan or a native store that refused gives access.
  watch(
    () =>
      [
        aiModelSettings.value.connections
          .filter((connection) => connection.providerID === 'chatgpt')
          .map((connection) => connection.id)
          .join('\0'),
        modelCredentialRevision.value,
        modelCredentialRefreshedRevision.value,
        nativeCredentialAccessRecovered.value
      ] as const,
    () => void refreshImageGenerationAvailability(aiModelSettings.value.connections),
    { immediate: true }
  )
}
