import { shallowRef, type ShallowRef } from 'vue'

import type { EditorStore } from '@/app/editor/active-store'

export function openVariablesDialog(store: EditorStore): void {
  store.state.variablesOpen = true
}

const pendingImports = new WeakMap<EditorStore, ShallowRef<File[] | null>>()

/** Token files a document's variables dialog has yet to read into an import. */
export function pendingTokenImport(store: EditorStore): ShallowRef<File[] | null> {
  let pending = pendingImports.get(store)
  if (!pending) {
    pending = shallowRef<File[] | null>(null)
    pendingImports.set(store, pending)
  }
  return pending
}

/** Opens the variables dialog on an import of these token files, as its Import button does. */
export function importTokenFiles(store: EditorStore, files: File[]): void {
  pendingTokenImport(store).value = files
  openVariablesDialog(store)
}

/** A request to show one variable, which the variables dialog selects in its collection. */
export interface VariableFocus {
  variableId: string
}

const pendingFocuses = new WeakMap<EditorStore, ShallowRef<VariableFocus | null>>()

/** The variable a document's variables dialog has yet to show. */
export function pendingVariableFocus(store: EditorStore): ShallowRef<VariableFocus | null> {
  let pending = pendingFocuses.get(store)
  if (!pending) {
    pending = shallowRef<VariableFocus | null>(null)
    pendingFocuses.set(store, pending)
  }
  return pending
}

/** Opens the variables dialog on the variable `variableId`, selected in its collection. */
export function openVariable(store: EditorStore, variableId: string): void {
  pendingVariableFocus(store).value = { variableId }
  openVariablesDialog(store)
}
