import { tryOnScopeDispose } from '@vueuse/core'
import { computed, ref, watch, type Ref } from 'vue'

import {
  createMCPConnectionDraft,
  mcpConnectionSettings,
  type MCPConnectionDraft
} from '@/app/integrations/mcp'
import { settingsErrorMessage } from '@/app/settings/credentials/errors'
import type { CredentialStatus } from '@/app/settings/credentials/types'
import type { SettingsSaveResult } from '@/app/settings/save-result'

import { enqueueMCPConnectionMutation } from '../mutations'
import type { MCPOAuthGrant } from '../oauth/grant'
import type { MCPConnectionID } from '../types'
import {
  connectionServices,
  credentialChange,
  grantCountsFor,
  recordedAuthentication,
  writeConnectionCredentials,
  type MCPCredentialChange
} from './credentials'

/** The editor's OAuth sign-in, which a save writes and opening another connection drops. */
export interface MCPConnectionSignInDraft {
  grant: Ref<MCPOAuthGrant | null>
  reset(): void
}

export function useMCPConnectionSettings(
  draft: Ref<MCPConnectionDraft>,
  tokenDraft: Ref<string>,
  automation: Readonly<Ref<{ bearerTokenRequired: string; signInRequired: string }>>,
  services = connectionServices,
  signIn: MCPConnectionSignInDraft = {
    grant: ref<MCPOAuthGrant | null>(null),
    reset: () => undefined
  }
) {
  const tokenStatus = ref<CredentialStatus>('missing')
  /** Whether the connection being edited had a sign-in saved when the editor opened it. */
  const grantStatus = ref<CredentialStatus>('missing')
  /** The URL the saved sign-in was given for while it holds tokens; it counts nowhere else. */
  const grantURL = ref<string | null>(null)
  /** Whether the connection being edited had a token when the editor opened it, or saved one since. */
  let hadToken = false
  /** Whether the connection being edited had a sign-in when the editor opened it, or saved one since. */
  let hadGrant = false
  const credentialCleared = ref(false)
  const error = ref('')
  const saveResult = ref<SettingsSaveResult | null>(null)
  const pending = ref(0)
  const busy = computed(() => pending.value > 0)

  let version = 0
  let disposed = false

  tryOnScopeDispose(() => {
    disposed = true
    version++
    tokenDraft.value = ''
  })

  const savedConnection = computed(() =>
    mcpConnectionSettings.value.connections.find((connection) => connection.id === draft.value.id)
  )

  function current(request: number): boolean {
    return !disposed && request === version
  }

  function startAdd(): void {
    version++
    saveResult.value = null
    draft.value = createMCPConnectionDraft()
    signIn.reset()
    hadToken = false
    hadGrant = false
    grantStatus.value = 'missing'
    grantURL.value = null
    credentialCleared.value = false
    tokenDraft.value = ''
    tokenStatus.value = 'missing'
    error.value = ''
  }

  async function startEdit(id: string): Promise<boolean> {
    const connection = mcpConnectionSettings.value.connections.find((item) => item.id === id)
    if (!connection) return false

    const request = ++version
    pending.value++
    saveResult.value = null
    draft.value = createMCPConnectionDraft(connection)
    signIn.reset()
    hadToken = connection.authentication.type === 'bearer'
    hadGrant = connection.authentication.type === 'oauth'
    credentialCleared.value = false
    tokenDraft.value = ''
    tokenStatus.value = 'missing'
    grantStatus.value = 'missing'
    grantURL.value = null
    error.value = ''

    try {
      const [status, grant, signedInAt] = await Promise.all([
        services.status(connection.id),
        services.grantStatus(connection.id),
        hadGrant ? services.grantURL(connection.id) : null
      ])
      if (!current(request)) return false

      tokenStatus.value = status
      grantStatus.value = grant
      grantURL.value = signedInAt
      return true
    } catch (cause) {
      if (!current(request)) return false

      error.value = settingsErrorMessage(cause)
      return true
    } finally {
      pending.value--
    }
  }

  /** Whether the connection's saved sign-in counts for `url`. */
  const signedInAt = (url: string) => grantCountsFor(grantURL.value, url)

  /** Refuses to enable a connection with neither the credential entered nor one saved. */
  function checkCredentialEntered(change: MCPCredentialChange, url: string): void {
    if (!change.enabled) return
    if (change.type === 'bearer' && !change.token.trim() && tokenStatus.value !== 'configured') {
      throw new Error(automation.value.bearerTokenRequired)
    }
    if (change.type === 'oauth' && !change.grant?.tokens && !signedInAt(url)) {
      throw new Error(automation.value.signInRequired)
    }
  }

  async function save(): Promise<SettingsSaveResult> {
    const progress = { persisted: false }
    saveResult.value = null
    const request = ++version
    pending.value++
    const id: MCPConnectionID = draft.value.id ?? `mcp-${crypto.randomUUID()}`
    draft.value.id = id
    const target = { ...draft.value, id }
    const token = tokenDraft.value
    const grant = signIn.grant.value
    const change = credentialChange(target, {
      token,
      grant,
      clearToken: credentialCleared.value,
      // Only a connection that used a token or a sign-in can hold one: a new one without either
      // never reaches the credential store, which may be paused or locked.
      mayHoldToken: hadToken || tokenStatus.value === 'configured',
      mayHoldGrant: hadGrant || grantStatus.value === 'configured'
    })
    error.value = ''

    try {
      checkCredentialEntered(change, target.url)
      const held = await enqueueMCPConnectionMutation(id, async () => {
        const connection = services.save({
          ...target,
          enabled: false,
          authenticationType: recordedAuthentication(change)
        })
        progress.persisted = true
        const held = await writeConnectionCredentials(
          services,
          connection,
          change,
          automation.value
        )
        hadToken = held.token ?? hadToken
        hadGrant = held.grant ?? hadGrant
        services.save({ ...target, id: connection.id })
        return held
      })
      if (!current(request)) return 'partial'

      if (tokenDraft.value === token) tokenDraft.value = ''
      if (held.grant !== undefined) {
        grantURL.value = held.grant && grant?.tokens ? grant.serverURL : null
        grantStatus.value = held.grant ? 'configured' : 'missing'
      }
      if (grant && signIn.grant.value === grant) signIn.grant.value = null
      saveResult.value = 'saved'
      return 'saved'
    } catch (cause) {
      const result = progress.persisted ? 'partial' : 'failed'
      if (current(request)) {
        error.value = settingsErrorMessage(cause)
        saveResult.value = result
      }
      return result
    } finally {
      pending.value--
    }
  }

  function clearCredential(): void {
    if (busy.value) return
    credentialCleared.value = true
    draft.value.enabled = false
    tokenDraft.value = ''
    tokenStatus.value = 'missing'
    error.value = ''
  }

  async function remove(): Promise<boolean> {
    saveResult.value = null
    const id = draft.value.id
    if (!id) return false

    const request = ++version
    pending.value++
    error.value = ''

    try {
      await enqueueMCPConnectionMutation(id, () => services.remove(id))
      return current(request)
    } catch (cause) {
      if (current(request)) error.value = settingsErrorMessage(cause)
      return false
    } finally {
      pending.value--
    }
  }

  watch(
    () => draft.value.authenticationType,
    (type) => {
      if (type === 'none') tokenDraft.value = ''
    }
  )

  return {
    draft,
    busy,
    cancel: startAdd,
    tokenStatus,
    grantStatus,
    grantURL,
    signedInAt,
    credentialCleared,
    error,
    saveResult,
    savedConnection,
    startAdd,
    startEdit,
    save,
    clearCredential,
    remove
  }
}
