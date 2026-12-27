import type { CopyOptions } from '@open-pencil/core'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import type { EditorStore } from '@/app/editor/active-store'
import { isDesignClipboardHTML } from '@/app/editor/clipboard/html'
import {
  clearInMemoryClipboardHTML,
  getInMemoryClipboardHTML,
  rememberedWebHTML,
  setInMemoryClipboardPayload
} from '@/app/editor/clipboard/memory'
import {
  pasteClipboardHTML,
  pasteLayerText,
  pastePoint
} from '@/app/editor/clipboard/paste/content'
import { pasteWebClipboard } from '@/app/editor/clipboard/paste/web'
import type { PasteResult, SystemClipboard } from '@/app/editor/clipboard/system/types'
import {
  readTauriClipboardImageFiles,
  readTauriClipboardText,
  readTauriSketchClipboard,
  writeTauriClipboardHTML,
  writeTauriClipboardText
} from '@/app/tauri/clipboard'
import { isTauri } from '@/app/tauri/env'

async function copySelection(store: EditorStore, options?: CopyOptions): Promise<boolean> {
  if (!isTauri()) return false
  try {
    const payload = await store.prepareCopy(options)
    const { html, plainText } = payload
    if (!html && !plainText) return false
    if (html) {
      await writeTauriClipboardHTML(html, plainText)
      setInMemoryClipboardPayload(payload)
    } else {
      await writeTauriClipboardText(plainText)
      clearInMemoryClipboardHTML()
    }
    return true
  } catch (error) {
    console.warn('Tauri clipboard copy failed', error)
    return false
  }
}

/**
 * Pastes the layers copied in Sketch, which it puts on the clipboard in its own type with images
 * of them; false when it holds none or they cannot be read, so the images or text paste instead.
 * Once the layers are in, the paste is done, even when the fonts they use fail to load.
 */
export async function pasteSketchLayers(store: EditorStore, cursorPos?: Vector): Promise<boolean> {
  const snapshot = await readTauriSketchClipboard()
    .then((copied) => (copied ? store.prepareSketchClipboard(copied) : null))
    .catch((error: unknown) => {
      console.warn('Sketch clipboard read failed', error)
      return null
    })
  if (!snapshot) return false
  await store.pasteSnapshot(snapshot, cursorPos).catch((error: unknown) => {
    console.warn('Sketch clipboard paste failed', error)
  })
  return true
}

async function pasteSelection(store: EditorStore, cursorPos?: Vector): Promise<PasteResult> {
  if (!isTauri()) return 'unavailable'
  try {
    if (await pasteSketchLayers(store, cursorPos)) return 'pasted'
    // The plugin fails to read text when the clipboard holds none, such as a Finder file copy.
    const text = (await readTauriClipboardText().catch(() => null)) ?? ''
    if (isDesignClipboardHTML(text)) {
      await pasteClipboardHTML(store, text, cursorPos)
      return 'pasted'
    }
    if (text && (await pasteLayerText(store, text, cursorPos))) return 'pasted'
    const matchingMemoryHTML = getInMemoryClipboardHTML(text)
    if (matchingMemoryHTML && isDesignClipboardHTML(matchingMemoryHTML)) {
      await pasteClipboardHTML(store, matchingMemoryHTML, cursorPos)
      return 'pasted'
    }
    // Copied images that cannot be read still leave any text to paste.
    const files = await readTauriClipboardImageFiles().catch((error: unknown) => {
      console.warn('Tauri clipboard file read failed', error)
      return null
    })
    if (files && files.length > 0) {
      const { x, y } = pastePoint(store, cursorPos)
      return (await store.placeFiles(files, x, y)) ? 'pasted' : 'empty'
    }
    // Text from elsewhere pastes as text, as ⌘V pastes it.
    if (text) {
      const clipboard = { html: rememberedWebHTML(text), text }
      return (await pasteWebClipboard(store, clipboard, cursorPos)) ? 'pasted' : 'empty'
    }
    return files ? 'empty' : 'unavailable'
  } catch (error) {
    console.warn('Tauri clipboard paste failed', error)
    return 'unavailable'
  }
}

export const tauriSystemClipboard: SystemClipboard = {
  copy: copySelection,
  paste: pasteSelection
}
