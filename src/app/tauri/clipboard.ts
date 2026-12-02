import { invoke } from '@tauri-apps/api/core'
import { readText, writeHtml, writeText } from '@tauri-apps/plugin-clipboard-manager'
import { compact } from 'es-toolkit'
import { basename } from 'pathe'
import * as v from 'valibot'

import { imageHeader } from '@open-pencil/scene-graph/images'

import { isTauri } from '@/app/tauri/env'

export async function writeTauriClipboardHTML(html: string, plainText: string) {
  if (!isTauri()) return false
  await writeHtml(html, plainText)
  return true
}

export async function writeTauriClipboardText(text: string) {
  if (!isTauri()) return false
  await writeText(text)
  return true
}

export async function readTauriClipboardText() {
  if (!isTauri()) return null
  return readText()
}

/**
 * The layers copied in Sketch, as Sketch's own pasteboard type holds them, which the webview
 * never sees; null when the clipboard holds none, as everywhere but macOS.
 */
export async function readTauriSketchClipboard(): Promise<Uint8Array | null> {
  if (!isTauri()) return null
  const buffer = await invoke<ArrayBuffer>('sketch_clipboard_layers')
  return buffer.byteLength > 0 ? new Uint8Array(buffer) : null
}

const clipboardPathsSchema = v.array(v.string())

/**
 * The pictures and SVG files copied in Finder, Explorer, or a file manager, which the webview
 * never sees, read through the app while the clipboard still lists them. Throws when the
 * clipboard cannot be read, or when it lists images and none of them could be read.
 */
export async function readTauriClipboardImageFiles(): Promise<File[]> {
  if (!isTauri()) return []
  const paths = v.parse(clipboardPathsSchema, await invoke('clipboard_image_files'))
  const files = await Promise.all(
    paths.map(async (path) => {
      const buffer = await invoke<ArrayBuffer>('read_clipboard_image_file', { path }).catch(
        () => null
      )
      if (!buffer) return null
      // An SVG has no header to read; Core knows it by its name.
      const type = imageHeader(new Uint8Array(buffer))?.type ?? ''
      return new File([buffer], basename(path), { type })
    })
  )
  const read = compact(files)
  if (paths.length > 0 && read.length === 0) throw new Error('Could not read the copied images')
  return read
}
