import { signOutFromCloud } from '@open-pencil/cloud/client'
import type { CloudDiscovery } from '@open-pencil/cloud/contract'
import { DEADLINE_MS, withDeadline } from '@open-pencil/std/timing'

import { leaveAfterSignOut } from '@/app/cloud-portal/site'
import { IS_CLOUD_SITE, IS_TAURI } from '@/constants'

import {
  findCloudServer,
  isCloudSiteServer,
  rememberCloudAccount,
  removeCloudServer
} from '../servers/store'
import {
  cloudConnection,
  cloudFetch,
  cloudServerFetch,
  discoverCloudServer,
  forgetCloudConnection,
  signedOutCloudConnection
} from './connection'
import { forgetCloudAccountCopies } from './forget'
import { clearCloudSessionToken, readCloudSessionToken } from './token'

export type CloudSignOutDependencies = {
  revoke: typeof signOutFromCloud
  clear(serverId: string): Promise<void>
}

const defaults: CloudSignOutDependencies = {
  revoke: signOutFromCloud,
  clear: clearCloudSessionToken
}

/**
 * Ends the session on the server first, so a failed sign-out keeps the token to try again
 * rather than leaving a live session behind, then forgets it here, along with the account's recent
 * documents and uploaded copies (`forgetCloudAccountCopies`). Signing out of the server
 * that serves this editor leaves it as a visit without an account would (`leaveAfterSignOut`).
 */
export async function signOutOfCloud(
  serverId: string,
  discovery: CloudDiscovery,
  dependencies: CloudSignOutDependencies = defaults
): Promise<void> {
  await dependencies.revoke(discovery, { fetch: cloudServerFetch(serverId) })
  await dependencies.clear(serverId)
  rememberCloudAccount(serverId, null)
  // Signed out, not checking: nothing else asks the server again until the window regains focus.
  signedOutCloudConnection(serverId, discovery)
  // The session is over either way. Recent is cleared first, and a copy this could not remove is
  // listed only in its own account's workspaces.
  await forgetCloudAccountCopies(serverId).catch((error: unknown) => {
    console.warn('[Cloud] Could not forget the account on this device', error)
  })
  if (IS_CLOUD_SITE && isCloudSiteServer(serverId)) leaveAfterSignOut(discovery.localEditor)
}

export type CloudDisconnectDependencies = CloudSignOutDependencies & {
  read(serverId: string): Promise<string | null>
  deadlineMs: number
}

const disconnectDefaults: CloudDisconnectDependencies = {
  ...defaults,
  read: readCloudSessionToken,
  deadlineMs: DEADLINE_MS.request
}

/**
 * Removes a server from the app, then ends its session on the server if there may be one. The app
 * forgets the server first, so neither a slow server nor a new sign-in there while it answers is
 * affected: the session ended is the one whose token was read here. The answer is false when that
 * session may still be active.
 */
export async function disconnectCloudServer(
  serverId: string,
  overrides: Partial<CloudDisconnectDependencies> = {}
): Promise<boolean> {
  const server = findCloudServer(serverId)
  if (!server) return true
  const { revoke, clear, read, deadlineMs } = { ...disconnectDefaults, ...overrides }
  const connection = cloudConnection(serverId)
  // An expired account counts: another tab of this browser may have signed back in to it.
  const hasAccount = (connection.account ?? server.account) !== null
  const servesEditor = IS_CLOUD_SITE && isCloudSiteServer(serverId)
  removeCloudServer(serverId)
  forgetCloudConnection(serverId)

  const endSession = async (): Promise<boolean> => {
    try {
      const token = await read(serverId)
      // A sign-in that finished while the token was read keeps its own.
      if (token && (await read(serverId)) === token) await clear(serverId).catch(() => undefined)
      // Only a browser may hold a session without a token, in its cookie.
      if (!token && (IS_TAURI || !hasAccount)) return true
      const discovery = await withDeadline(deadlineMs, async (signal) => {
        const found = connection.discovery ?? (await discoverCloudServer(server.url))
        // Too late: the app already said the session may still be active.
        signal.throwIfAborted()
        // Not cancelled at the deadline: a request that arrives late still ends the session.
        await revoke(found, { fetch: cloudFetch, accessToken: token ?? undefined })
        return found
      })
      if (servesEditor) leaveAfterSignOut(discovery.localEditor)
      return true
    } catch (error) {
      console.warn('[Cloud] Could not end the session on the server', error)
      return false
    }
  }
  const forgetCopies = forgetCloudAccountCopies(serverId).catch((error: unknown) => {
    console.warn('[Cloud] Could not forget the account on this device', error)
  })
  const [ended] = await Promise.all([endSession(), forgetCopies])
  return ended
}
