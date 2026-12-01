import { messageStores } from '@open-pencil/vue/i18n'

import { getActiveEditorStoreOrNull } from '@/app/editor/active-store'
import type { EditorStore } from '@/app/editor/session'
import { openLibraryManager } from '@/app/libraries/manager'
import { useLibraryService } from '@/app/libraries/service'
import { toast } from '@/app/shell/ui'
import { onTabDocumentShown } from '@/app/tabs/open/show'

/**
 * Says once a document is open when libraries it uses published something newer, with the way to
 * review it, as Figma does on opening a file; nothing changes in the document until then.
 */
async function noticeLibraryUpdates(editor: EditorStore): Promise<void> {
  if (![...editor.graph.enabledLibraries.values()].some((binding) => binding.enabled)) return
  const service = useLibraryService()
  // A Cloud document reads its own workspace's libraries.
  service.bindEditor(editor)
  try {
    await service.refresh(editor)
  } catch {
    // A library that can't be read now is reported when the person opens the libraries.
    return
  }
  const count = service.updates.value.length
  if (count === 0 || editor !== getActiveEditorStoreOrNull()) return
  const messages = messageStores['panels/libraries'].get()
  toast.info(messages.libraryUpdatesAvailable(count), {
    label: messages.reviewLibraryUpdates,
    run: () => openLibraryManager('updates')
  })
}

/** Watches documents opening for library updates; returns what stops it. */
export function watchLibraryUpdatesOnOpen(): () => void {
  const { off } = onTabDocumentShown((editor) => {
    void noticeLibraryUpdates(editor)
  })
  return off
}
