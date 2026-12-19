import { save } from '@tauri-apps/plugin-dialog'

import { DOCUMENT_EXTENSIONS } from '@open-pencil/core/io'
import type { DocumentKind } from '@open-pencil/scene-graph'
import { messageStores } from '@open-pencil/vue/i18n'

import { pickBrowserSaveFile } from '@/app/document/io/capability'
import { documentFileName } from '@/app/document/io/names'

/** What the save dialog calls a document's file type. */
function fileTypeName(kind: DocumentKind): string {
  const files = messageStores.files.get()
  const names: Record<DocumentKind, string> = {
    design: files.figmaFileType,
    board: files.figJamFileType,
    slides: files.figmaSlidesFileType
  }
  return names[kind]
}

export async function chooseTauriFigSavePath(kind: DocumentKind) {
  return save({
    defaultPath: documentFileName('Untitled', kind),
    filters: [{ name: fileTypeName(kind), extensions: [DOCUMENT_EXTENSIONS[kind]] }]
  })
}

export function chooseBrowserFigSaveHandle(kind: DocumentKind) {
  return pickBrowserSaveFile({
    suggestedName: documentFileName('Untitled', kind),
    types: [
      {
        description: fileTypeName(kind),
        accept: { 'application/octet-stream': [`.${DOCUMENT_EXTENSIONS[kind]}`] }
      }
    ]
  })
}
