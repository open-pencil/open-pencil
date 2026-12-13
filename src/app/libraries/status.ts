import { computed, ref, watch } from 'vue'

import { errorMessage } from '@open-pencil/std/errors'
import { messageStores } from '@open-pencil/vue/i18n'

import { getActiveEditorStoreOrNull, useEditorStore } from '@/app/editor/active-store'
import type { EditorStore } from '@/app/editor/session'
import { notificationMessages } from '@/app/i18n/notifications'
import type { LibraryProblem } from '@/app/libraries/catalog/document'
import {
  keepPickedFile,
  keptFileFor,
  libraryFileName,
  libraryFilePath,
  pickedFileCatalog,
  placeLibraryFile,
  pickLibraryFile,
  type PickedLibraryFile,
  usesLibraryFiles
} from '@/app/libraries/places/files'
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
  /** Whether the document says where the library is, as a gallery library it names but can't find. */
  placed: boolean
  /**
   * Whether the person can find the library's file: the document can use library files, as one
   * kept on this computer can, but not one kept in a bucket or a workspace.
   */
  locatable: boolean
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
  // A document saved to a bucket or a workspace meanwhile reads no library file.
  if (!usesLibraryFiles(editor)) return false
  placeLibraryFile(editor, libraryId, picked)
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
          fileName: location?.kind === 'file' ? libraryFileName(location) : null,
          placed: !!location,
          locatable: (problem === 'access' || problem === 'missing') && usesLibraryFiles(editor)
        }
      ]
    })
  })

  async function act(libraryId: string, action: (editor: EditorStore) => Promise<unknown>) {
    if (busy.value) return
    busy.value = libraryId
    try {
      await action(editor)
      // A tab gone to the back meanwhile is read when it comes to the front again.
      if (getActiveEditorStoreOrNull()?.graph === editor.graph) await service.refresh(editor)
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
      if (location?.kind !== 'file' || !usesLibraryFiles(editor)) return
      if (!isTauri()) {
        const kept = await keptFileFor(libraryId, location)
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
      // A document kept in a bucket or a workspace reads no library file, however it is placed.
      if (!usesLibraryFiles(editor)) return
      const picked = await pickLibraryFile()
      if (picked) await useFileFor(editor, libraryId, picked)
    })
  }

  function retry(libraryId: string) {
    return act(libraryId, async () => undefined)
  }

  return { issues, busy, allowAccess, locate, retry }
}
