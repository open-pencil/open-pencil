import { useEventListener } from '@vueuse/core'

import { extractImageFilesFromClipboard } from '@open-pencil/vue/canvas/drop'
import { hasDocumentTextSelection, isEditing } from '@open-pencil/vue/editor/keyboard'

import type { EditorStore } from '@/app/editor/active-store'
import { isDesignClipboardHTML } from '@/app/editor/clipboard/html'
import { getInMemoryClipboardHTML, matchingClipboardSnapshot } from '@/app/editor/clipboard/memory'
import {
  isFigmaSpecPaste,
  isLayerText,
  pasteClipboardHTML,
  pasteFigmaSpec,
  pasteLayerText,
  pastePoint
} from '@/app/editor/clipboard/paste/content'
import { pasteWebClipboard } from '@/app/editor/clipboard/paste/web'
import { pasteFromClipboard } from '@/app/editor/clipboard/system'
import { browserSystemClipboard } from '@/app/editor/clipboard/system/browser'
import { pasteSketchLayers, tauriSystemClipboard } from '@/app/editor/clipboard/system/tauri'
import type { SystemClipboard } from '@/app/editor/clipboard/system/types'
import { isTauri } from '@/app/tauri/env'

function cursorPosition(store: EditorStore) {
  const { cursorCanvasX: ccx, cursorCanvasY: ccy } = store.state
  return ccx != null && ccy != null ? { x: ccx, y: ccy } : undefined
}

export async function copyAndDeleteSelection(
  store: EditorStore,
  clipboard: SystemClipboard = browserSystemClipboard
): Promise<boolean> {
  try {
    const selectedIds = new Set(store.state.selectedIds)
    if (!(await clipboard.copy(store)) || !selectionMatches(store, selectedIds)) return false
    store.deleteSelected()
    return true
  } catch (error) {
    console.warn('Browser clipboard cut failed', error)
    return false
  }
}

/**
 * Cancels a middle-button release outside text fields. WebKitGTK pastes the primary selection when
 * the middle button is let go, which would drop it on the canvas as a text layer; the middle button
 * pans here, so only fields keep that paste.
 */
export function cancelPrimarySelectionPaste(event: PointerEvent) {
  if (event.button === 1 && !isEditing(event)) event.preventDefault()
}

function selectionMatches(store: EditorStore, selectedIds: Set<string>): boolean {
  return (
    selectedIds.size === store.state.selectedIds.size &&
    [...selectedIds].every((id) => store.state.selectedIds.has(id))
  )
}

export function bindEditorClipboard(store: EditorStore) {
  useEventListener(window, 'pointerup', cancelPrimarySelectionPaste, { capture: true })

  useEventListener(window, 'copy', (e: ClipboardEvent) => {
    if (isEditing(e) || hasDocumentTextSelection()) return
    e.preventDefault()
    if (isTauri()) {
      void tauriSystemClipboard.copy(store)
      return
    }
    void browserSystemClipboard.copy(store)
  })

  useEventListener(window, 'cut', (e: ClipboardEvent) => {
    if (isEditing(e)) return
    e.preventDefault()
    if (isTauri()) {
      const selectedIds = new Set(store.state.selectedIds)
      void tauriSystemClipboard.copy(store).then((copied) => {
        if (copied && selectionMatches(store, selectedIds)) store.deleteSelected()
        return undefined
      })
      return
    }
    void copyAndDeleteSelection(store)
  })

  useEventListener(window, 'paste', (e: ClipboardEvent) => {
    if (isEditing(e)) return
    e.preventDefault()

    // The event's data is read now, as it is gone once the event ends.
    const pasted: PastedData = {
      cursorPos: cursorPosition(store),
      imageFiles: extractImageFilesFromClipboard(e),
      html: e.clipboardData?.getData('text/html') ?? '',
      text: e.clipboardData?.getData('text/plain') ?? ''
    }
    if (!isTauri()) {
      pasteEventData(store, pasted)
      return
    }
    // Layers copied in Sketch come with images of them, which the event holds, and the layers in
    // a type only the app reads, so the app looks for them first. Like our own layers, they keep
    // the position they were copied at.
    void pasteSketchLayers(store).then((done) => {
      if (!done) pasteEventData(store, pasted)
      return undefined
    })
  })
}

/** What a paste event held, read while it lasted. */
interface PastedData {
  cursorPos: ReturnType<typeof cursorPosition>
  imageFiles: File[]
  html: string
  text: string
}

/** Pastes what a paste event held: images, our layers, layer text, or text and web pages. */
function pasteEventData(store: EditorStore, pasted: PastedData) {
  const { cursorPos, imageFiles, html, text } = pasted
  if (imageFiles.length) {
    const { x, y } = pastePoint(store, cursorPos)
    void store.placeImageFiles(imageFiles, x, y)
    return
  }

  // Like Figma, Paste keeps the copied position; Paste here in the canvas menu uses the cursor.
  if (html && isDesignClipboardHTML(html)) {
    void pasteClipboardHTML(store, html)
    return
  }

  // Blocks copied from a Figma Spec paste as a spec of their Markdown, else as text.
  if (isFigmaSpecPaste({ html, text })) {
    const pageId = store.state.currentPageId
    void (async () => {
      if (await pasteFigmaSpec(store, { html, text }, cursorPos)) return
      // The text goes where the paste was made, never onto a page shown since.
      if (store.state.currentPageId !== pageId) return
      await pasteWebClipboard(store, { html, text }, cursorPos)
    })()
    return
  }

  if (isLayerText(text)) {
    void pasteLayerText(store, text, cursorPos)
    return
  }

  // A copy of ours whose markers the browser dropped still pastes as the copied layers.
  if (html && matchingClipboardSnapshot(html)) {
    void pasteClipboardHTML(store, html)
    return
  }

  // Text and web pages from elsewhere paste as text, as in Figma, offering layers for HTML.
  if (html || text) {
    void pasteWebClipboard(store, { html, text }, cursorPos)
    return
  }

  // A file copied in Finder or Explorer reaches the webview as no data at all.
  if (isTauri()) {
    void pasteFromClipboard(store, undefined, tauriSystemClipboard)
    return
  }

  const memoryHTML = getInMemoryClipboardHTML()
  if (memoryHTML) {
    void pasteClipboardHTML(store, memoryHTML)
  }
}
