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

async function pasteSelection(store: EditorStore, cursorPos?: Vector): Promise<PasteResult> {
  if (!isTauri()) return 'unavailable'
  try {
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
