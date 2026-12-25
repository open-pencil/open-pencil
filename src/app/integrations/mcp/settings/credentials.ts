import { connectionGrantStore, serializeMCPOAuthGrant, type MCPOAuthGrant } from '../oauth/grant'
import {
  mcpConnectionCredentialStatus,
  mcpConnectionGrantStatus,
  removeMCPConnection,
  sameMCPConnectionURL,
  saveMCPConnectionDraft,
  setMCPConnectionCredential,
  setMCPConnectionGrant
} from '../store'
import type { MCPConnection, MCPConnectionDraft, MCPConnectionID } from '../types'

/**
 * The URL the connection's saved sign-in was given for, when it still holds tokens; a record the
 * server's refusal left with its registration alone signs nobody in.
 */
async function savedGrantURL(id: MCPConnectionID): Promise<string | null> {
  const grant = await connectionGrantStore(id).read()
  return grant?.tokens ? grant.serverURL : null
}

/** Whether a saved sign-in given for `grantURL` counts for `url` as typed in the editor. */
export function grantCountsFor(grantURL: string | null, url: string): boolean {
  return grantURL !== null && sameMCPConnectionURL(url, grantURL)
}

export const connectionServices = {
  status: mcpConnectionCredentialStatus,
  grantStatus: mcpConnectionGrantStatus,
  grantURL: savedGrantURL,
  save: saveMCPConnectionDraft,
  setCredential: setMCPConnectionCredential,
  setGrant: setMCPConnectionGrant,
  remove: removeMCPConnection
}
export type MCPConnectionServices = typeof connectionServices

/** What a save writes to the credential store besides the connection itself. */
export interface MCPCredentialChange {
  type: MCPConnectionDraft['authenticationType']
  enabled: boolean
  /** A token entered in the editor; blank when none was. */
  token: string
  /** A sign-in made in the editor and not saved yet. */
  grant: MCPOAuthGrant | null
  /** Whether a token the connection may still hold goes. */
  removeToken: boolean
  /** Whether a sign-in the connection may still hold goes. */
  removeGrant: boolean
  /**
   * Whether the connection may hold a sign-in, which an OAuth save without a new one drops when it
   * was given for another URL, since it counts for no other.
   */
  mayHoldGrant: boolean
}

/** What saving `target` writes, from the editor's entered credentials and what it may hold. */
export function credentialChange(
  target: Pick<MCPConnectionDraft, 'authenticationType' | 'enabled'>,
  entered: {
    token: string
    grant: MCPOAuthGrant | null
    /** Whether the editor cleared the saved token. */
    clearToken: boolean
    mayHoldToken: boolean
    mayHoldGrant: boolean
  }
): MCPCredentialChange {
  const type = target.authenticationType
  const { token, clearToken, mayHoldGrant } = entered
  const mayHoldToken = clearToken || entered.mayHoldToken
  return {
    type,
    enabled: target.enabled,
    token,
    grant: entered.grant,
    removeToken: mayHoldToken && (type !== 'bearer' || (clearToken && !token.trim())),
    removeGrant: mayHoldGrant && type !== 'oauth',
    mayHoldGrant
  }
}

/**
 * How the connection is recorded while its credentials are written: as the kind whose credential
 * is being removed, so a save after a failed removal, even after a restart, tries again.
 */
export function recordedAuthentication(
  change: MCPCredentialChange
): MCPConnectionDraft['authenticationType'] {
  if (change.removeToken) return 'bearer'
  if (change.removeGrant) return 'oauth'
  return change.type
}

/**
 * Removes the credentials the connection no longer uses and writes the one it does, refusing to
 * enable a connection whose token or sign-in is missing. Answers which credentials it now holds,
 * for those this save changed.
 */
export async function writeConnectionCredentials(
  services: MCPConnectionServices,
  connection: MCPConnection,
  change: MCPCredentialChange,
  messages: { bearerTokenRequired: string; signInRequired: string }
): Promise<{ token?: boolean; grant?: boolean }> {
  const held: { token?: boolean; grant?: boolean } = {}
  if (change.removeToken) {
    await services.setCredential(connection.id, '')
    held.token = false
  }
  if (change.removeGrant) {
    await services.setGrant(connection.id, null)
    held.grant = false
  }
  if (change.type === 'bearer') {
    if (change.token.trim()) {
      await services.setCredential(connection.id, change.token)
      held.token = true
    } else if (change.enabled && (await services.status(connection.id)) !== 'configured') {
      throw new Error(messages.bearerTokenRequired)
    }
  }
  if (change.type === 'oauth') {
    if (change.grant) {
      await services.setGrant(connection.id, serializeMCPOAuthGrant(change.grant))
      held.grant = true
    } else if (change.enabled || change.mayHoldGrant) {
      const url = await services.grantURL(connection.id)
      if (url !== connection.transport.url) {
        if (change.mayHoldGrant) {
          await services.setGrant(connection.id, null)
          held.grant = false
        }
        if (change.enabled) throw new Error(messages.signInRequired)
      }
    }
  }
  return held
}
