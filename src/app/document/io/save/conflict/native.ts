import { message } from '@tauri-apps/plugin-dialog'

import { messageStores } from '@open-pencil/vue/i18n'

import type { NativeMessageDialog } from '@/app/document/close/native'

import type { ConflictChoice } from './prompt'

/** Desktop uses the platform alert, as closing a document with unsaved changes does. */
export async function chooseNativeConflict(
  documentName: string,
  show: NativeMessageDialog = message
): Promise<ConflictChoice> {
  const files = messageStores.files.get()
  const { cancel } = messageStores.common.get()
  const result = await show(files.replaceChangedFileDescription, {
    title: files.replaceChangedFile({ name: documentName }),
    kind: 'warning',
    buttons: { yes: files.replaceFile, no: files.reloadFile, cancel }
  })
  if (result === files.replaceFile) return 'replace'
  if (result === files.reloadFile) return 'reload'
  return 'cancel'
}
