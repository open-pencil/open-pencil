import { computed, onScopeDispose, ref, watch, type Ref } from 'vue'

import { maxOf } from '@open-pencil/std/arrays'
import { errorMessage } from '@open-pencil/std/errors'
import { messageStores } from '@open-pencil/vue/i18n'

import { followWorkspaceLibraries, workspaceLibraryCatalog } from '@/app/cloud/integration'
import type { EditorStore } from '@/app/editor/session'
import { notificationMessages } from '@/app/i18n/notifications'
import { createActiveStorageAdapter, storagePreferencesComplete } from '@/app/integrations/storage'
import { activeStorageProviderID } from '@/app/integrations/storage/preferences'
import {
  readLibraryCatalogSource,
  readLibraryPriority,
  StorageLibraryCatalog,
  type LibraryCatalogSource,
  type LibraryService
} from '@/app/libraries'
import type { LibraryAssetUpdateGroup } from '@/app/libraries/updates/groups'
import { scopeLibraryUpdateGroups } from '@/app/libraries/updates/groups'
import { toast } from '@/app/shell/ui'

export function useLibraryManager(
  open: Ref<boolean>,
  editor: EditorStore,
  service: LibraryService
) {
  const section = ref<'browse' | 'updates'>('browse')
  const loading = ref(false)
  const showAllPages = ref(false)
  const applying = ref<string | null>(null)
  const updateGroups = ref<LibraryAssetUpdateGroup[]>([])
  /**
   * Whether this opening's first read has finished. The dialog shows once it has, so it never
   * opens on the previous opening's updates, or on none, and then fills in.
   */
  const ready = ref(false)
  let requestId = 0
  watch(
    open,
    (isOpen) => {
      if (!isOpen) return
      ready.value = false
      // A read still running from before this opening must not mark it ready.
      requestId++
    },
    { flush: 'sync' }
  )
  const visibleUpdateGroups = computed(() =>
    scopeLibraryUpdateGroups(editor, updateGroups.value, showAllPages.value)
  )
  /**
   * Updates of libraries no asset row shown here offers, such as one changing only the styles and
   * variables it brought in, which are the whole document's, or one whose instances are on other
   * pages.
   */
  const libraryUpdates = computed(() =>
    service.updates.value.flatMap((update) => {
      if (visibleUpdateGroups.value.some((group) => group.libraryId === update.libraryId)) return []
      const summary = service.summaries.value.find((item) => item.libraryId === update.libraryId)
      return [
        {
          libraryId: update.libraryId,
          name: summary?.name ?? update.libraryId,
          changeCount: update.changes.length
        }
      ]
    })
  )

  /** Whether the document is in a Cloud workspace, whose libraries it may use. */
  const workspaceAvailable = ref(workspaceLibraryCatalog(editor) !== null)

  async function refresh() {
    const request = ++requestId
    loading.value = true
    workspaceAvailable.value = workspaceLibraryCatalog(editor) !== null
    followWorkspaceLibraries(editor, service)
    let read = false
    try {
      await service.refresh(editor)
      const groups = await service.getUpdateGroups(editor)
      if (request === requestId) updateGroups.value = groups
      read = true
    } catch (cause) {
      if (request === requestId) {
        toast.error(notificationMessages.get().operationFailed({ error: errorMessage(cause) }))
      }
    } finally {
      if (request === requestId) {
        loading.value = false
        // A first read that failed has nothing current to show, so the dialog does not open.
        if (read || ready.value) ready.value = true
        else open.value = false
      }
    }
  }

  async function runOperation(operation: () => Promise<void>): Promise<void> {
    try {
      await operation()
    } catch (cause) {
      toast.error(notificationMessages.get().operationFailed({ error: errorMessage(cause) }))
    }
  }

  async function setSource(source: LibraryCatalogSource) {
    await runOperation(async () => {
      if (source === 'local') service.useLocalCatalog()
      else if (source === 'cloud') {
        const catalog = workspaceLibraryCatalog(editor)
        if (!catalog) {
          throw new Error(messageStores['panels/libraries'].get().workspaceLibrariesUnavailable)
        }
        service.useRemoteCatalog('cloud', catalog)
      } else {
        const providerId = activeStorageProviderID.value
        if (!storagePreferencesComplete(providerId)) throw new Error('Storage is not configured')
        const objects = createActiveStorageAdapter(providerId).libraryObjects
        if (!objects) throw new Error('Storage libraries are unavailable')
        service.useRemoteCatalog('storage', new StorageLibraryCatalog(objects))
      }
      await refresh()
    })
  }

  async function toggleLibrary(libraryId: string) {
    loading.value = true
    try {
      await runOperation(async () => {
        if (editor.graph.enabledLibraries.get(libraryId)?.enabled)
          await service.disable(editor, libraryId)
        else await service.enable(editor, libraryId)
        await refresh()
      })
    } finally {
      loading.value = false
    }
  }

  function preferLibrary(libraryId: string) {
    const priority = maxOf([
      0,
      ...service.summaries.value.map((item) => readLibraryPriority(item.libraryId))
    ])
    service.setPriority(libraryId, priority + 1)
  }

  async function updateAsset(group: LibraryAssetUpdateGroup) {
    applying.value = `${group.libraryId}:${group.assetKey}`
    try {
      await runOperation(async () => {
        await service.applyUpdateGroups(editor, [group], `Update ${group.name}`)
        await refresh()
      })
    } finally {
      applying.value = null
    }
  }

  async function updateLibrary(update: { libraryId: string; name: string }) {
    applying.value = `library:${update.libraryId}`
    try {
      await runOperation(async () => {
        await service.applyUpdateGroups(editor, [], `Update ${update.name}`, [update.libraryId])
        await refresh()
      })
    } finally {
      applying.value = null
    }
  }

  async function updateAll() {
    applying.value = 'all'
    try {
      await runOperation(async () => {
        await service.applyUpdateGroups(
          editor,
          visibleUpdateGroups.value,
          'Update all library assets',
          libraryUpdates.value.map((update) => update.libraryId)
        )
        await refresh()
      })
    } finally {
      applying.value = null
    }
  }

  watch(
    () => [open.value, editor.state.currentPageId] as const,
    ([isOpen]) => {
      if (isOpen) void refresh()
    },
    { immediate: true }
  )

  // A collaborator's change to the document's libraries shows while the manager is open.
  onScopeDispose(
    editor.onEditorEvent('document:libraries-changed', () => {
      if (open.value) void refresh()
    })
  )

  const source = readLibraryCatalogSource()
  if (source === 'storage' && !open.value) void setSource('storage')

  return {
    section,
    loading,
    ready,
    workspaceAvailable,
    showAllPages,
    applying,
    visibleUpdateGroups,
    libraryUpdates,
    refresh,
    setSource,
    toggleLibrary,
    preferLibrary,
    updateAsset,
    updateLibrary,
    updateAll
  }
}
