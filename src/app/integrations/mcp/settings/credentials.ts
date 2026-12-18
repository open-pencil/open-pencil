import {
  connectionGrantStore,
  grantFor,
  serializeMCPOAuthGrant,
  type MCPOAuthGrant
} from '../oauth/grant'
import {
  mcpConnectionCredentialStatus,
  mcpConnectionGrantStatus,
  removeMCPConnection,
  saveMCPConnectionDraft,
  setMCPConnectionCredential,
  setMCPConnectionGrant
} from '../store'
import type { MCPConnection, MCPConnectionDraft, MCPConnectionID } from '../types'

export const connectionServices = {
  status: mcpConnectionCredentialStatus,
  grantStatus: mcpConnectionGrantStatus,
  /** Whether the saved sign-in was given for `url`; another URL's needs a new sign-in. */
  grantMatches: async (id: MCPConnectionID, url: string) =>
    (await grantFor(connectionGrantStore(id), url)) !== null,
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
    } else if (
      change.enabled &&
      !(await services.grantMatches(connection.id, connection.transport.url))
    ) {
      throw new Error(messages.signInRequired)
    }
  }
  return held
}
