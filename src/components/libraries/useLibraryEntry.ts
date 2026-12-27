import { computed } from 'vue'

import type { EditorStore } from '@/app/editor/session'
import type { LibraryService } from '@/app/libraries'
import { openLibraryManager } from '@/app/libraries/manager'

export function useLibraryEntry(editor: EditorStore, service: LibraryService) {
  const updateCount = computed(() => {
    const outdatedBindings = service.summaries.value.filter((summary) => {
      const binding = editor.graph.enabledLibraries.get(summary.libraryId)
      return binding?.enabled && binding.revisionId !== summary.latestRevisionId
    }).length
    return Math.max(outdatedBindings, service.updates.value.length)
  })

  function openManager() {
    openLibraryManager(updateCount.value > 0 ? 'updates' : 'browse')
  }

  return { updateCount, openManager }
}
