import { shallowRef } from 'vue'

import { createMutex } from '@open-pencil/std/async'

import { IS_TAURI } from '@/constants'

import { chooseNativeConflict } from './native'

/** Write over the changed file, read it in place of the edits here, or leave both as they are. */
export type ConflictChoice = 'replace' | 'reload' | 'cancel'

export const conflictPrompt = shallowRef<{ documentName: string } | null>(null)
let resolvePrompt: ((choice: ConflictChoice) => void) | null = null

/** One question at a time, as two documents may find their files changed at once. */
const questions = createMutex()

export function answerConflictPrompt(choice: ConflictChoice): void {
  const resolve = resolvePrompt
  resolvePrompt = null
  conflictPrompt.value = null
  resolve?.(choice)
}

export function chooseConflict(documentName: string): Promise<ConflictChoice> {
  return questions.run(() => {
    if (IS_TAURI) return chooseNativeConflict(documentName)
    return new Promise<ConflictChoice>((resolve) => {
      resolvePrompt = resolve
      conflictPrompt.value = { documentName }
    })
  })
}
