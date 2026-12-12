import { isEqual } from 'es-toolkit'
import { computed, ref, watch } from 'vue'

import { errorMessage } from '@open-pencil/std/errors'
import { messageStores } from '@open-pencil/vue/i18n'

import { getActiveEditorStoreOrNull, useEditorStore } from '@/app/editor/active-store'
import type { EditorStore } from '@/app/editor/session'
import { notificationMessages } from '@/app/i18n/notifications'
import type { LibraryProblem } from '@/app/libraries/catalog/document'
import {
  keepPickedFile,
  libraryFileName,
  libraryFilePath,
  pickedFileCatalog,
  pickedFileLocation,
  pickLibraryFile,
  type PickedLibraryFile
} from '@/app/libraries/places/files'
import { keptLibraryFile } from '@/app/libraries/places/handles'
import { useLibraryService } from '@/app/libraries/service'
import { toast } from '@/app/shell/ui'
import { isTauri } from '@/app/tauri/env'

/** A library the document uses but can't read now. */
export interface LibraryIssue {
  libraryId: string
  name: string
  problem: LibraryProblem
  /** The library file the document expects, by name, for a library kept in a file. */
  fileName: string | null
}

/**
 * Turns the library on at the file the person picked, once the file publishes that very library;
 * a file that publishes another one is refused.
 */
async function useFileFor(
  editor: EditorStore,
  libraryId: string,
  picked: PickedLibraryFile
): Promise<boolean> {
  const summary = (await pickedFileCatalog(picked).listLibraries()).at(0)
  if (summary?.libraryId !== libraryId) {
    toast.error(
      messageStores['panels/libraries']
        .get()
        .libraryFileIsAnother({ name: summary?.name ?? libraryId })
    )
    return false
  }
  await keepPickedFile(picked, summary)
  const location = pickedFileLocation(editor, picked)
  editor.updateEnabledLibraries((bindings) => {
    const binding = bindings.get(libraryId)
    if (binding && !isEqual(binding.location, location)) {
      bindings.set(libraryId, { ...binding, location })
    }
  })
  return true
}

/**
 * The libraries the tab's document uses but can't read, with what the person can do: give the
 * app the file it may not read yet, find a file that moved, or try again. The document keeps
 * drawing them from the copies it holds meanwhile.
 */
export function useDocumentLibraryStatus() {
  const service = useLibraryService()
  // The strip comes with its tab, so it speaks of that tab's document.
  const editor = useEditorStore()
  const busy = ref<string | null>(null)

  // The document is read whenever its tab comes to the front, the first time included.
  watch(
    () => getActiveEditorStoreOrNull()?.graph === editor.graph,
    (shown) => {
      const uses = [...editor.graph.enabledLibraries.values()].some((binding) => binding.enabled)
      // A read that fails says so when the person opens the libraries.
      if (shown && uses) service.refresh(editor).catch(() => undefined)
    },
    { immediate: true }
  )

  const issues = computed<LibraryIssue[]>(() => {
    const { editor: read, problems } = service.unreachableLibraries.value
    // What was read of another document says nothing of this one.
    if (read?.graph !== editor.graph) return []
    return [...problems].flatMap(([libraryId, problem]) => {
      const binding = editor.graph.enabledLibraries.get(libraryId)
      if (!binding?.enabled) return []
      const location = binding.location
      return [
        {
          libraryId,
          name: binding.name ?? libraryId,
          problem,
          fileName: location?.kind === 'file' ? libraryFileName(location) : null
        }
      ]
    })
  })

  async function act(libraryId: string, action: (editor: EditorStore) => Promise<unknown>) {
    if (busy.value) return
    busy.value = libraryId
    try {
      await action(editor)
      await service.refresh(editor)
    } catch (cause) {
      toast.error(notificationMessages.get().operationFailed({ error: errorMessage(cause) }))
    } finally {
      busy.value = null
    }
  }

  /**
   * Gives the app the library file it may not read yet: on the desktop the Open dialog starts at
   * the file, so one click gives it, as reopening a recent file does; a browser asks to read the
   * file it was given again.
   */
  function allowAccess(libraryId: string) {
    return act(libraryId, async (editor) => {
      const location = editor.graph.enabledLibraries.get(libraryId)?.location
      if (location?.kind !== 'file') return
      if (!isTauri()) {
        const kept = await keptLibraryFile(libraryId)
        if (kept) await kept.handle.requestPermission?.({ mode: 'read' })
        return
      }
      const picked = await pickLibraryFile(libraryFilePath(editor, location) ?? undefined)
      if (picked) await useFileFor(editor, libraryId, picked)
    })
  }

  /** Finds a library file that moved: the person picks it, and the document keeps where it is. */
  function locate(libraryId: string) {
    return act(libraryId, async (editor) => {
      const picked = await pickLibraryFile()
      if (picked) await useFileFor(editor, libraryId, picked)
    })
  }

  function retry(libraryId: string) {
    return act(libraryId, async () => undefined)
  }

  return { issues, busy, allowAccess, locate, retry }
}
