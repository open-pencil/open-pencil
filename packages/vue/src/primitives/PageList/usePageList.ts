import { computed } from 'vue'

import { useEditor } from '#vue/editor/context'
import { usePageListPages } from '#vue/primitives/PageList/pages'

/**
 * Returns reactive page state and page-management actions.
 *
 * Use this composable to build page switchers, page lists, or navigation
 * panels without manually reading the graph in each component.
 */
export function usePageList() {
  const editor = useEditor()

  const pages = usePageListPages(editor)
  const currentPageId = computed(() => editor.state.currentPageId)

  return {
    editor,
    pages,
    currentPageId,
    switchPage: editor.switchPage,
    addPage: editor.addPage,
    deletePage: editor.deletePage,
    movePage: editor.movePage,
    renamePage: editor.renamePage
  }
}
