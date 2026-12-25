import { shallowRef } from 'vue'

import { saveAskingToReplace, type ConflictingDocument } from '@/app/document/io/save/conflict/save'
import { IS_TAURI } from '@/constants'

import { confirmDocumentClose, type ClosableDocument, type CloseChoice } from './controller'
import { chooseNativeDocumentClose } from './native'

export const closePrompt = shallowRef<{ documentName: string } | null>(null)
let resolvePrompt: ((choice: CloseChoice) => void) | null = null
let pending = Promise.resolve()

export function answerClosePrompt(choice: CloseChoice): void {
  const resolve = resolvePrompt
  resolvePrompt = null
  closePrompt.value = null
  resolve?.(choice)
}

export function requestDocumentClose(
  document: ClosableDocument & ConflictingDocument,
  documentName: string
) {
  const result = pending.then(() =>
    confirmDocumentClose(
      document,
      async () => {
        if (IS_TAURI) return chooseNativeDocumentClose(documentName)
        return new Promise<CloseChoice>((resolve) => {
          resolvePrompt = resolve
          closePrompt.value = { documentName }
        })
      },
      () => saveAskingToReplace(document)
    )
  )
  pending = result.then(
    () => undefined,
    () => undefined
  )
  return result
}
