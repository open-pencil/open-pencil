import { computed, onScopeDispose, ref, watch, type Ref } from 'vue'

import { maxOf } from '@open-pencil/std/arrays'
import { errorMessage } from '@open-pencil/std/errors'
import { messageStores } from '@open-pencil/vue/i18n'

import { getActiveEditorStoreOrNull, ownEditorStore } from '@/app/editor/active-store'
import type { EditorStore } from '@/app/editor/session'
import { notificationMessages } from '@/app/i18n/notifications'
import { readLibraryPriority, type LibraryService } from '@/app/libraries'
import { LibraryNotPublishedError } from '@/app/libraries/catalog/library-document'
import {
  keepPickedFile,
  pickedFileCatalog,
  pickedFileLocation,
  pickLibraryFile,
  usesLibraryFiles
} from '@/app/libraries/places/files'
import { scopeLibraryUpdateGroups } from '@/app/libraries/updates/groups'
import type { LibraryAssetUpdateGroup } from '@/app/libraries/updates/groups'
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

  /** Whether the document can use library files, as a desktop document can; follows its moves. */
  const filesAvailable = computed(() => usesLibraryFiles(editor))

  async function refresh() {
    const request = ++requestId
    loading.value = true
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

  /**
   * Adds a library file the person picks, and turns it on for the document it was started from,
   * though another tab comes to the front meanwhile; the dialog then shows that tab, not this one.
   */
  async function addLibraryFile() {
    const target = ownEditorStore(editor)
    const inFront = () => getActiveEditorStoreOrNull() === target
    try {
      await runOperation(async () => {
        // A picker that fails, not one the person cancels, is reported as the read after it is.
        const picked = await pickLibraryFile()
        if (!picked) return
        loading.value = true
        const catalog = pickedFileCatalog(picked)
        const summaries = await catalog.listLibraries().catch((cause: unknown) => {
          const message = messageStores['panels/libraries'].get().libraryFileNotPublished
          throw cause instanceof LibraryNotPublishedError ? new Error(message, { cause }) : cause
        })
        const summary = summaries.at(0)
        if (!summary) return
        await keepPickedFile(picked, summary)
        // The picked file, though the document named another for the library before, or this
        // computer knows another file publishing it.
        const revision = await catalog.getRevision(summary.libraryId)
        await service.enableRevision(target, revision, () => pickedFileLocation(target, picked))
        if (inFront()) await refresh()
      })
    } finally {
      loading.value = false
    }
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

  return {
    section,
    loading,
    ready,
    filesAvailable,
    showAllPages,
    applying,
    visibleUpdateGroups,
    libraryUpdates,
    refresh,
    addLibraryFile,
    toggleLibrary,
    preferLibrary,
    updateAsset,
    updateLibrary,
    updateAll
  }
}
