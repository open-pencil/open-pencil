import type { Vector } from '@open-pencil/scene-graph/primitives'

import type { EditorStore } from '@/app/editor/active-store'
import { browserSystemClipboard } from '@/app/editor/clipboard/system/browser'
import { tauriSystemClipboard } from '@/app/editor/clipboard/system/tauri'
import type { PasteResult, SystemClipboard } from '@/app/editor/clipboard/system/types'
import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'
import { isTauri } from '@/app/tauri/env'

export function resolveSystemClipboard(): SystemClipboard {
  return isTauri() ? tauriSystemClipboard : browserSystemClipboard
}

export async function executeClipboardCommand(
  store: EditorStore,
  command: 'copy' | 'cut',
  clipboard: SystemClipboard = resolveSystemClipboard()
): Promise<boolean> {
  if (command === 'copy') return clipboard.copy(store)

  const selectedIds = new Set(store.state.selectedIds)
  const copied = await clipboard.copy(store)
  if (!copied) return false
  const selectionUnchanged =
    selectedIds.size === store.state.selectedIds.size &&
    [...selectedIds].every((id) => store.state.selectedIds.has(id))
  if (!selectionUnchanged) return false
  store.deleteSelected()
  return true
}

/**
 * Paste from the system clipboard, saying why when nothing was pasted: the clipboard could not
 * be read, or it holds nothing OpenPencil pastes, such as a document or a file of another kind.
 */
export async function pasteFromClipboard(
  store: EditorStore,
  cursorPos?: Vector,
  clipboard: SystemClipboard = resolveSystemClipboard()
): Promise<PasteResult> {
  const result = await clipboard.paste(store, cursorPos)
  const messages = notificationMessages.get()
  if (result === 'empty') toast.error(messages.clipboardNothingToPaste)
  else if (result === 'unavailable') toast.error(messages.clipboardAccessBlocked)
  return result
}

export type { PasteResult, SystemClipboard } from './types'
