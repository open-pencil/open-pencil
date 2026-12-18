import { watchEffect } from 'vue'

import { siteProfile } from '@/app/settings/site-profile'
import { activeTab } from '@/app/tabs'
import { IS_CLOUD_SITE, IS_TAURI } from '@/constants'

import { watchCloudComments } from '../comments/sync'
import { watchCloudDocumentNotices } from '../documents/notifications'
/**
 * Everything the rest of the app uses from Cloud. A build with `VITE_OPENPENCIL_CLOUD=off`
 * resolves this module to `./off`, which offers the same names and does nothing, so Cloud's code
 * stays out of that build; app code outside Cloud's folders imports Cloud only from here.
 */
import type { SaveToCloud } from '../drafts/save'
import { watchCloudRooms } from '../rooms/live'
import { cloudServers, homeCloudServer, isCloudSiteServer } from '../servers/store'
import { cloudConnection } from '../sessions/connection'
import { watchCloudAccountSwitches } from '../sessions/forget'
import { startCloudSessions } from '../sessions/startup'
import { CLOUD_STORAGE_PROVIDER_ID } from '../sessions/token'

export {
  cloudAIAvailable,
  cloudAIIdentity,
  cloudAIClient,
  cloudAIWorkspaces,
  firstCloudAIWorkspace,
  cloudBillingURL,
  cloudMonthlyAllowance,
  cloudOwnsWorkspace,
  renewCloudAIToken,
  type CloudAIWorkspace
} from '../ai/access'
export { fetchOfficialTour } from '../community/tour'
export { cloudDocumentAddress } from '../documents/link'
export { isCloudBinding } from '../documents/status'
export { saveDocument } from '../drafts/save'
export { openCloudShare } from '../sharing/dialog'
export { cloudSaveDestinations, cloudUploadFailure, signInToSaveTo } from '../documents/save'
export { useHomeCloud } from '../home'
export { officialCloudSignedIn } from '../servers/official'
export { openingCloudLink } from '../sessions/startup'
export { CLOUD_STORAGE_PROVIDER_ID } from '../sessions/token'
export {
  isVersionHistoryOpen,
  openVersionDialog,
  openVersionHistory,
  shownEditorStore,
  versionPreviewKey
} from '../versions/history'

/** This build has Cloud; whether it shows depends on the server's listing or a preview. */
export const CLOUD_INCLUDED: boolean = true

/**
 * Starts Cloud sign-ins, links, live rooms, comments, document notifications, and forgetting an
 * account another replaced;
 * returns what stops their watchers.
 */
export function startCloud(options: {
  leaveLinkAddress(): Promise<unknown>
  saveTo: SaveToCloud
}): () => void {
  const stopProfile = watchEffect(() => {
    const binding = IS_TAURI ? activeTab.value?.store.getStorageBinding() : null
    const desktopServer =
      binding?.providerId === CLOUD_STORAGE_PROVIDER_ID
        ? binding.profileId
        : homeCloudServer.value?.id
    const serverId = IS_CLOUD_SITE
      ? cloudServers.value.find((entry) => isCloudSiteServer(entry.id))?.id
      : IS_TAURI
        ? desktopServer
        : null
    const connection = serverId ? cloudConnection(serverId) : null
    siteProfile.value = connection?.state === 'signed-in' ? connection.account : null
  })
  const stopRooms = watchCloudRooms()
  const stopComments = watchCloudComments()
  const stopAccountSwitches = watchCloudAccountSwitches()
  const stopNotices = watchCloudDocumentNotices()
  void startCloudSessions(options)
  return () => {
    stopProfile()
    siteProfile.value = null
    stopRooms()
    stopComments()
    stopAccountSwitches()
    stopNotices()
  }
}
