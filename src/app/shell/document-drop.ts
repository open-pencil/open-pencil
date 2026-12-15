import { useEventListener } from '@vueuse/core'

import { filterCanvasFiles } from '@open-pencil/vue/canvas/drop'

import { isCodeComponentFile } from '@/app/code/components/instances'
import { placeFiles } from '@/app/document/io/place'
import { getActiveEditorStoreOrNull } from '@/app/editor/active-store'
import { isDesignTokenFileName } from '@/app/editor/tokens/design-tokens'
import { importTokenFiles } from '@/app/editor/tokens/dialog'
import {
  isDOMDocumentFile,
  isMarkdownFile,
  openDesignFile,
  openDesignFileBatch
} from '@/app/shell/menu/files'

interface DroppedFile {
  file: File
  handle: Promise<FileSystemFileHandle | null>
}

function hasFiles(event: DragEvent): boolean {
  return event.dataTransfer?.types.includes('Files') ?? false
}

/** A file handle lets the tab save back to the dropped file; only Chromium provides one. */
async function fileHandle(item: DataTransferItem): Promise<FileSystemFileHandle | null> {
  if (!item.getAsFileSystemHandle) return null
  try {
    const handle = await item.getAsFileSystemHandle()
    return handle instanceof FileSystemFileHandle ? handle : null
  } catch {
    return null
  }
}

/**
 * The dropped files and their handles. The drag data is only readable while the drop event
 * runs, so every file and handle request is taken before anything awaits.
 */
function droppedFiles(transfer: DataTransfer): DroppedFile[] {
  const dropped: DroppedFile[] = []
  for (const item of transfer.items) {
    if (item.kind !== 'file') continue
    const file = item.getAsFile()
    if (file) dropped.push({ file, handle: fileHandle(item) })
  }
  return dropped
}

/** The canvas a drop landed on, when it landed on one. */
function canvasUnder(event: DragEvent): HTMLCanvasElement | null {
  const target = event.target
  return target instanceof HTMLCanvasElement && target.dataset.testId === 'canvas-element'
    ? target
    : null
}

/**
 * Opens documents dropped anywhere on the window in new tabs, as File → Open does. Images, SVG,
 * and Lottie files dropped on the canvas stay with it, which places them; HTML pages, Markdown and
 * Vue and React component files dropped on the canvas of an open document are placed there too, as
 * layers, as a spec and as code instances, a DESIGN.md as a spec whose front matter and the
 * document's tokens stay in step; design token files open the variables import of
 * the document in view; any other file reports that it cannot be opened
 * instead of being ignored.
 */
export function useDocumentDrop() {
  useEventListener(window, 'dragover', (event: DragEvent) => {
    if (!hasFiles(event)) return
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
  })

  useEventListener(window, 'drop', (event: DragEvent) => {
    if (!event.dataTransfer || !hasFiles(event)) return
    // Without this the browser would navigate away to show the file.
    event.preventDefault()
    // The canvas places what it can of what lands on it; anything dropped elsewhere opens here.
    const canvas = canvasUnder(event)
    // Classify each file itself: `getAsFile()` may return a new `File`, not one from `files`.
    const dropped = droppedFiles(event.dataTransfer).filter(
      ({ file }) => !canvas || filterCanvasFiles([file]).length === 0
    )
    const tokens = dropped.filter(({ file }) => isDesignTokenFileName(file.name))
    const store = getActiveEditorStoreOrNull()
    // HTML, Markdown and component files dropped on an open document's canvas join it, as images
    // and SVG do.
    const pages =
      store && canvas
        ? dropped.filter(
            ({ file }) =>
              isDOMDocumentFile(file.name) ||
              isMarkdownFile(file.name) ||
              isCodeComponentFile(file.name)
          )
        : []
    // Token files are imported into the open document's variables, as its Import button does.
    if (tokens.length > 0 && store)
      importTokenFiles(
        store,
        tokens.map(({ file }) => file)
      )
    if (store && canvas && pages.length > 0) {
      const bounds = canvas.getBoundingClientRect()
      const point = store.screenToCanvas(event.clientX - bounds.left, event.clientY - bounds.top)
      void placeFiles(
        store,
        pages.map(({ file }) => file),
        point
      )
    }
    const documents = dropped.filter(
      (entry) => (!store || !tokens.includes(entry)) && !pages.includes(entry)
    )
    if (documents.length === 0) return
    void openDesignFileBatch(
      documents,
      ({ file }) => file.name,
      async ({ file, handle }) => openDesignFile(file, (await handle) ?? undefined)
    )
  })
}
