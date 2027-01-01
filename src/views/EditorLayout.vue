<script setup lang="ts">
import { useEventListener } from '@vueuse/core'
import { onMounted, onScopeDispose, onUnmounted, watch } from 'vue'
import { useRouter } from 'vue-router'

import { provideLibraryAssetSource } from '@open-pencil/vue/controls/library-assets'
import { useMessages } from '@open-pencil/vue/i18n'

import { watchCloudAISetup } from '@/app/ai/providers/openpencil/setup'
import { makeFigmaFromStore } from '@/app/automation/bridge/figma-factory'
import { createAutomationCommandHandlers } from '@/app/automation/bridge/handlers'
import { startCloud } from '@/app/cloud/integration'
import { useAutosaveFeedback } from '@/app/document/autosave/feedback'
import { useDocumentCloseProtection } from '@/app/document/close/use'
import { endRecoverySession, startRecoverySession } from '@/app/document/recovery/session'
import { provideEditorStore, useFollowingEditorStore } from '@/app/editor/active-store'
import { useLibraryService } from '@/app/libraries'
import { watchLibraryMainComponents } from '@/app/libraries/main-component'
import { libraryManagerOpen, libraryManagerSection } from '@/app/libraries/manager'
import { watchLibraryUpdatesOnOpen } from '@/app/libraries/notice'
import { offerCrashReports } from '@/app/reports/crash'
import {
  forgetFrozenSession,
  rememberFrozenSession,
  restoreDiscardedSession
} from '@/app/shell/memory/discard'
import { followMemoryPressure, whenMemoryShort } from '@/app/shell/memory/pressure'
import { releaseRebuildableMemory } from '@/app/shell/memory/release'
import { commitFocusedField } from '@/app/shell/menu/save-actions'
import { leaveTab } from '@/app/shell/tab-leave'
import { activeTheme, useAppTheme } from '@/app/shell/theme'
import { provideThemeComponents } from '@/app/shell/theme/components'
import { toast } from '@/app/shell/ui'
import { useRestartApprovals } from '@/app/shell/updater/approvals'
import { scheduleStartupUpdateCheck } from '@/app/shell/updater/check'
import { useWebUpdates } from '@/app/shell/updater/web'
import { openSaveTo } from '@/app/storage/save-to/session'
import { kickSyncEngine } from '@/app/storage/sync'
import { activeTab, documentStores, prepareForReload } from '@/app/tabs'
import CampaignPromptHost from '@/components/campaigns/CampaignPromptHost.vue'
import { CloudHosts } from '@/components/cloud/integration'
import FileConflictDialog from '@/components/document/FileConflictDialog.vue'
import OpenURLDialog from '@/components/document/open-url/OpenURLDialog.vue'
import UnsavedChangesDialog from '@/components/document/UnsavedChangesDialog.vue'
import LibraryBrowserDialog from '@/components/libraries/browser/LibraryBrowserDialog.vue'
import LibraryManagerDialog from '@/components/libraries/LibraryManagerDialog.vue'
import PublishLibraryDialog from '@/components/libraries/PublishLibraryDialog.vue'
import LibraryUpdateReviewDialog from '@/components/libraries/review/LibraryUpdateReviewDialog.vue'
import ReportDialogHost from '@/components/reports/ReportDialogHost.vue'
import SaveToHost from '@/components/save-to/SaveToHost.vue'
import AISetupDialog from '@/components/settings/ai-setup/AISetupDialog.vue'
import SettingsDialog from '@/components/settings/SettingsDialog.vue'
import UsageStatsPrompt from '@/components/sharing/UsageStatsPrompt.vue'
import AppShell from '@/components/shell/AppShell.vue'
import AppToaster from '@/components/shell/AppToaster.vue'
import VoiceCallAudio from '@/components/voice-call/VoiceCallAudio.vue'

/**
 * The editor app around its workspace: the services that run while it is open, such as Cloud
 * sessions, autosave, recovery, updates, and sync, and the dialogs any of its views can open.
 */
const updates = useMessages('updates')
const router = useRouter()

provideEditorStore(useFollowingEditorStore())
provideLibraryAssetSource(useLibraryService().assetSource)
onScopeDispose(watchLibraryUpdatesOnOpen())
onScopeDispose(watchLibraryMainComponents())
useAppTheme()
provideThemeComponents(() => activeTheme.value.components)
useDocumentCloseProtection()
useAutosaveFeedback()
useRestartApprovals()
useWebUpdates()
startRecoverySession()
// The tab left commits what is typed and closes what floats over the page, before another tab's
// workspace replaces it.
watch(() => activeTab.value?.id, leaveTab, { flush: 'sync' })
// Memory the system runs short of goes back from what the open documents can rebuild.
followMemoryPressure()
onScopeDispose(whenMemoryShort(() => releaseRebuildableMemory(documentStores())))
// A page in the back may be frozen and then discarded without being told. Unsaved edits are
// copied for recovery as it is hidden, while the copy can still finish; a frozen page's storage
// callbacks may never run. At the freeze itself only what runs at once is left: what can be
// rebuilt goes, so the page weighs less, and the tab remembers this session to reopen.
useEventListener(document, 'visibilitychange', () => {
  if (document.visibilityState === 'hidden') void prepareForReload()
})
useEventListener(document, 'freeze', () => {
  releaseRebuildableMemory(documentStores())
  rememberFrozenSession()
})
useEventListener(document, 'resume', forgetFrozenSession)
// A page the browser discarded comes back with the unsaved work it froze with.
void restoreDiscardedSession().catch((error: unknown) => {
  console.warn('[Memory] Could not reopen the work of a discarded page', error)
})
useEventListener(window, 'pagehide', () => {
  // A field still being typed in, such as a slide's notes, writes what it shows first.
  commitFocusedField()
  void prepareForReload()
  endRecoverySession()
})
// A page restored from the back/forward cache runs on in the session it had.
useEventListener(window, 'pageshow', (event) => {
  if (event.persisted) startRecoverySession()
})

onMounted(() => {
  toast.setupGlobalErrorHandler()
  void offerCrashReports()
  void scheduleStartupUpdateCheck(updates)
  void kickSyncEngine()
  onUnmounted(
    startCloud({
      leaveLinkAddress: () => router.isReady().then(() => router.replace('/')),
      saveTo: (store, serverId) => openSaveTo(store, { profileId: serverId }),
      handleAutomationRequest: createAutomationCommandHandlers(makeFigmaFromStore).handleRequest
    })
  )
  // Signing in to a Cloud plan with AI sets the models up, so nobody has to choose one.
  onUnmounted(watchCloudAISetup())
})
</script>

<template>
  <AppShell>
    <RouterView />
  </AppShell>
  <SettingsDialog />
  <AISetupDialog />
  <SaveToHost />
  <CloudHosts />
  <UnsavedChangesDialog />
  <FileConflictDialog />
  <OpenURLDialog />
  <LibraryManagerDialog v-model="libraryManagerOpen" :initial-section="libraryManagerSection" />
  <LibraryBrowserDialog />
  <PublishLibraryDialog />
  <LibraryUpdateReviewDialog />
  <UsageStatsPrompt />
  <CampaignPromptHost />
  <ReportDialogHost />
  <AppToaster />
  <VoiceCallAudio />
</template>
