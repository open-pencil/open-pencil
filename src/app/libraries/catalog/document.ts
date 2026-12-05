import type { LibraryCatalog } from '@open-pencil/core/library'
import type { ComponentCatalog } from '@open-pencil/core/tools'

import type { EditorStore } from '@/app/editor/session'
import type { LibraryService } from '@/app/libraries/service'

import type { RoutedLibraryCatalog } from './routed'

/**
 * The catalog one document's reads go to, from the service's routed catalog; null leaves them to
 * the source chosen for every document.
 */
export type DocumentCatalogReader = (
  editor: EditorStore,
  catalog: RoutedLibraryCatalog
) => LibraryCatalog | null

/**
 * The catalog the tools of `editor`'s document use: it lists and inserts components in that
 * document, whichever document another tool call or tab used the service for since.
 */
export function documentCatalog(service: LibraryService, editor: EditorStore): ComponentCatalog {
  return {
    listLibraries: () => service.catalogOf(editor).listLibraries(),
    listComponents: (input) => service.listComponents(input, editor),
    insertComponent: (input) => service.insertComponent(input, editor)
  }
}
