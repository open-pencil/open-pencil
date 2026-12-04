import type { ComponentCatalog } from '@open-pencil/core/tools'

import type { EditorStore } from '@/app/editor/session'
import type { LibraryService } from '@/app/libraries/service'

/**
 * The catalog the tools of `editor`'s document use: it lists and inserts components in that
 * document, whichever document another tool call or tab used the service for since.
 */
export function documentCatalog(service: LibraryService, editor: EditorStore): ComponentCatalog {
  return {
    listLibraries: () => service.listLibraries(),
    listComponents: (input) => service.listComponents(input, editor),
    insertComponent: (input) => service.insertComponent(input, editor)
  }
}
