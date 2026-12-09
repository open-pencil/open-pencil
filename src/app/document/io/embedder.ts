// A page that frames the browser app can hand it a document and keep it, through
// `@open-pencil/embed`: it names its own origin with `?embedder=<origin>`, opens a file, hears when
// the document's edits are unsaved, and keeps the file each time the document is saved, or asks
// for it. Cloud embeds speak the same protocol (`src/views/embed/EmbedView.vue`).
import { watch } from 'vue'

import { serveEmbedder, type EmbedListener, type EmbedPeer } from '@open-pencil/embed'
import type { DocumentKind } from '@open-pencil/scene-graph'

import { documentFileName } from '@/app/document/io/names'
import type { DocumentKeeper } from '@/app/document/io/types'

/** The open document as the bridge sees it: its edited state, and the ways it saves. */
export interface EmbeddedDocument {
  readonly state: { documentName: string; documentKind: DocumentKind }
  hasUnsavedChanges: () => boolean
  saveDocumentCopy: (write: (data: Uint8Array) => Promise<void>) => Promise<boolean>
  setKeptDocumentSource: (keeper: DocumentKeeper) => void
}

export interface EmbedderIo<Document extends EmbeddedDocument> {
  open: (file: File) => Promise<Document>
  /** Whether the document's tab is still open. */
  isOpen: (document: Document) => boolean
}

/** A frame the bridge talks from: the window it listens on and the page around it. */
export type EmbedderFrame = EmbedListener & { parent: EmbedPeer }

/** Starts answering the page at `origin`; returns a function that stops it. */
export function startEmbedderBridge<Document extends EmbeddedDocument>(
  origin: string,
  frame: EmbedderFrame,
  io: EmbedderIo<Document>
) {
  let document: Document | null = null
  let stopWatching: (() => void) | null = null
  let stopped = false

  const connection = serveEmbedder({
    origin,
    listener: frame,
    page: frame.parent,
    handlers: {
      async open({ file, save }) {
        const opened = await io.open(file)
        if (stopped) return {}
        stopWatching?.()
        document = opened
        if (save) {
          opened.setKeptDocumentSource({
            keep: async (kept) => {
              await connection.request('save', { file: kept })
            }
          })
        }
        stopWatching = watch(
          () => opened.hasUnsavedChanges(),
          (edited) => connection.tell('edited', { edited })
        )
        connection.tell('opened', { name: opened.state.documentName })
        return {}
      },
      async export() {
        const open = document && io.isOpen(document) ? document : null
        if (!open) throw new Error('No document is open')
        const name = documentFileName(open.state.documentName, open.state.documentKind)
        const written: File[] = []
        await open.saveDocumentCopy(async (bytes) => {
          written.push(
            new File([Uint8Array.from(bytes)], name, { type: 'application/octet-stream' })
          )
        })
        const file = written.at(0)
        if (!file) throw new Error('The document could not be saved')
        return { file }
      }
    }
  })

  return () => {
    stopped = true
    stopWatching?.()
    connection.close()
  }
}
