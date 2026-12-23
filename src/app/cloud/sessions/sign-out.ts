import { signOutFromCloud } from '@open-pencil/cloud/client'
import type { CloudDiscovery } from '@open-pencil/cloud/contract'

import { leaveAfterSignOut } from '@/app/cloud-portal/site'
import { IS_CLOUD_SITE } from '@/constants'

import {
  findCloudServer,
  isCloudSiteServer,
  rememberCloudAccount,
  removeCloudServer
} from '../servers/store'
import {
  cloudConnection,
  cloudServerFetch,
  forgetCloudConnection,
  signedOutCloudConnection
} from './connection'
import { forgetCloudAccountCopies } from './forget'
import { clearCloudSessionToken } from './token'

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

/**
 * Whether a server may still hold a session of this app: any account it knows, even one waiting for
 * approval, terms, or a second step, or closed, unless the server said the session is over.
 */
function mayHoldSession(serverId: string): boolean {
  const { state, account } = cloudConnection(serverId)
  if (state === 'expired' || state === 'signed-out') return false
  return (account ?? findCloudServer(serverId)?.account ?? null) !== null
}

/**
 * Removes a server from the app, ending its session on the server first when there may be one. The
 * app forgets the server either way; the answer is false when the session could not be ended.
 */
export async function disconnectCloudServer(
  serverId: string,
  dependencies: CloudSignOutDependencies = defaults
): Promise<boolean> {
  const { discovery } = cloudConnection(serverId)
  let ended = true
  if (discovery && mayHoldSession(serverId)) {
    try {
      await signOutOfCloud(serverId, discovery, dependencies)
    } catch (error) {
      console.warn('[Cloud] Could not end the session on the server', error)
      ended = false
    }
  }
  await dependencies.clear(serverId).catch(() => undefined)
  forgetCloudConnection(serverId)
  removeCloudServer(serverId)
  return ended
}
