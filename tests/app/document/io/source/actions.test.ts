import { afterEach, describe, expect, test } from 'bun:test'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { libraryResourcesPastedTwice } from '@open-pencil/test-support/library'

import { createEditorStore, type EditorStore } from '@/app/editor/session'

const CLOUD = { providerId: 'cloud', containerId: 'workspace', documentId: 'document' }

let store: EditorStore

function storedDocument() {
  store = createEditorStore(new SceneGraph())
  store.setStorageDocumentSource(CLOUD, 'Untitled')
  return store
}

afterEach(() => store.dispose())

describe('renaming a document', () => {
  test('marks a stored document changed under its new name', () => {
    storedDocument().renameDocument('  Checkout ')
    expect(store.state.documentName).toBe('Checkout')
    expect(store.hasUnsavedChanges()).toBe(true)
  })

  test('leaves the document saved when the name stays the same or is blank', () => {
    storedDocument().renameDocument(' Untitled ')
    store.renameDocument('   ')
    expect(store.state.documentName).toBe('Untitled')
    expect(store.hasUnsavedChanges()).toBe(false)
  })

  test('keeps a read-only document as it is', () => {
    storedDocument().setReadOnly(true)
    store.renameDocument('Other')
    expect(store.state.documentName).toBe('Untitled')
    expect(store.hasUnsavedChanges()).toBe(false)
  })

  test('shows a new name for a file without calling it unsaved', () => {
    store = createEditorStore(new SceneGraph())
    store.markDocumentSaved()
    store.renameDocument('Checkout')
    expect(store.state.documentName).toBe('Checkout')
    expect(store.hasUnsavedChanges()).toBe(false)
  })
})

describe('opening a document', () => {
  test('opens a stored document saved', () => {
    expect(storedDocument().hasUnsavedChanges()).toBe(false)
  })

  // #2441: opening makes the extra copies the document's own, which its file lacks until saved.
  test('counts the library copies a 0.17 file held twice as a change to save', async () => {
    await initCodec()
    const saved = await exportFigFile(libraryResourcesPastedTwice())
    store = createEditorStore(await parseFigFile(saved.slice().buffer))
    store.setStorageDocumentSource(CLOUD, 'Nuxt UI v4')
    expect(store.hasUnsavedChanges()).toBe(true)
  })
})
