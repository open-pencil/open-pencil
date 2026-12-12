import { afterEach, describe, expect, test } from 'bun:test'

import {
  createLibraryRevision,
  keepLibraryPublication,
  readPublishedLibraryRevision,
  readSourceLibraryPublication,
  writeSourceLibraryPublication
} from '@open-pencil/core/library'
import { SceneGraph } from '@open-pencil/scene-graph'

import { createEditorStore } from '@/app/editor/session'
import {
  discoverPublicationChanges,
  LibraryNotSavedError,
  publishDocumentLibrary
} from '@/app/libraries/publish/document'

const editors: Array<ReturnType<typeof createEditorStore>> = []

afterEach(() => {
  for (const editor of editors.splice(0)) editor.dispose()
})

function libraryDocument() {
  const graph = new SceneGraph()
  graph.createNode('COMPONENT', graph.getPages()[0].id, { name: 'Button', componentKey: 'button' })
  const editor = createEditorStore(graph)
  editors.push(editor)
  return editor
}

const everything = { libraryId: 'kit', name: 'Kit', selectedAssetKeys: new Set(['button']) }

describe('publishing a library file', () => {
  test('offers every asset anew in a file that published before files kept their versions', async () => {
    const editor = libraryDocument()
    writeSourceLibraryPublication(editor.graph, {
      libraryId: 'kit',
      revisionId: 'old',
      name: 'Kit'
    })

    const { publication, changes } = await discoverPublicationChanges(editor, null)
    expect(publication?.libraryId).toBe('kit')
    expect(changes.map((change) => [change.kind, change.asset.key])).toEqual([['added', 'button']])
    const revision = await publishDocumentLibrary(editor, null, everything)
    expect(revision.manifest.previousRevisionId).toBe('old')
  })

  test('goes back to what it published when the file can’t be saved', async () => {
    const editor = libraryDocument()
    const first = await createLibraryRevision({
      libraryId: 'kit',
      name: 'Kit',
      graph: editor.graph
    })
    keepLibraryPublication(editor.graph, first)
    editor.graph.createNode('COMPONENT', editor.graph.getPages()[0].id, {
      name: 'Card',
      componentKey: 'card'
    })
    editor.hasWritableSource = () => true
    editor.saveFigFile = () => Promise.resolve(false)
    const input = { ...everything, selectedAssetKeys: new Set(['card']) }

    await expect(publishDocumentLibrary(editor, null, input)).rejects.toBeInstanceOf(
      LibraryNotSavedError
    )
    expect(readSourceLibraryPublication(editor.graph)?.revisionId).toBe(first.manifest.revisionId)
    expect((await readPublishedLibraryRevision(editor.graph))?.manifest.revisionId).toBe(
      first.manifest.revisionId
    )
    // Publishing again offers the same change.
    const { changes } = await discoverPublicationChanges(editor, null)
    expect(changes.map((change) => change.asset.key)).toEqual(['card'])
  })
})
