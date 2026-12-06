import { useLibraryService } from '@/app/libraries/service'

import { watchCloudComments } from '../comments/sync'
import { watchCloudDocumentNotices } from '../documents/notifications'
/**
 * Everything the rest of the app uses from Cloud. A build with `VITE_OPENPENCIL_CLOUD=off`
 * resolves this module to `./off`, which offers the same names and does nothing, so Cloud's code
 * stays out of that build; app code outside Cloud's folders imports Cloud only from here.
 */
import type { SaveToCloud } from '../drafts/save'
import {
  communityLibraryCatalog,
  documentWorkspaceCatalog,
  followWorkspaceLibraries
} from '../libraries'
import type { HandleAutomationRequest } from '../pairing/run'
import { watchCloudRooms } from '../rooms/live'
import { watchCloudAccountSwitches } from '../sessions/forget'
import { startCloudSessions } from '../sessions/startup'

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
export { followWorkspaceLibraries, workspaceLibraryCatalog } from '../libraries'
export { saveDocument } from '../drafts/save'
export { openCloudShare } from '../sharing/dialog'
export { cloudSaveDestinations, cloudUploadFailure, signInToSaveTo } from '../documents/save'
export { useHomeCloud } from '../home'
export { pairedWithAgent } from '../pairing/stored'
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
 * Starts Cloud sign-ins, links, live rooms, comments, document notifications, forgetting an
 * account another replaced, and the community gallery's libraries; returns what stops their
 * watchers.
 */
export function startCloud(options: {
  leaveLinkAddress(): Promise<unknown>
  saveTo: SaveToCloud
  handleAutomationRequest: HandleAutomationRequest
}): () => void {
  const stopRooms = watchCloudRooms()
  const stopComments = watchCloudComments()
  const stopAccountSwitches = watchCloudAccountSwitches()
  const stopNotices = watchCloudDocumentNotices()
  const libraries = useLibraryService()
  libraries.followWorkspacesWith(followWorkspaceLibraries)
  libraries.readDocumentsWith(documentWorkspaceCatalog)
  libraries.useCommunityCatalog(communityLibraryCatalog())
  void startCloudSessions(options)
  return () => {
    stopRooms()
    stopComments()
    stopAccountSwitches()
    stopNotices()
  }
}
