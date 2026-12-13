import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'

import { createEditorStore } from '@/app/editor/session'
import {
  libraryFileLocations,
  placeLibraryFile,
  rebaseLibraryFiles,
  restoreLibraryFiles
} from '@/app/libraries/places/files'

function usingFile(graph: SceneGraph, libraryId: string, path: string) {
  graph.enabledLibraries.set(libraryId, {
    libraryId,
    revisionId: 'r1',
    enabled: true,
    location: { kind: 'file', path }
  })
}

function pathOf(graph: SceneGraph, libraryId: string) {
  const location = graph.enabledLibraries.get(libraryId)?.location
  return location?.kind === 'file' ? location.path : null
}

describe('the library files of a document whose Save As failed', () => {
  test('go back as they were, and one located meanwhile is named from the old folder', () => {
    const graph = new SceneGraph()
    usingFile(graph, 'kit', 'design/kit.fig')
    usingFile(graph, 'brand', 'design/brand.fig')
    const paths = { plannedPath: '/b/doc.fig', restoredPath: '/a/doc.fig' }
    const before = libraryFileLocations(graph)
    rebaseLibraryFiles(graph, paths.restoredPath, paths.plannedPath)
    const moved = libraryFileLocations(graph)
    // Located while the save waited, named from the folder the document was going to.
    usingFile(graph, 'brand', 'replacement.fig')
    usingFile(graph, 'icons', 'icons.fig')

    restoreLibraryFiles(graph, before, moved, paths)

    expect(pathOf(graph, 'kit')).toBe('design/kit.fig')
    expect(pathOf(graph, 'brand')).toBe('../b/replacement.fig')
    expect(pathOf(graph, 'icons')).toBe('../b/icons.fig')
  })

  test('name a file located during a first save absolutely', () => {
    const graph = new SceneGraph()
    usingFile(graph, 'kit', 'kit.fig')

    restoreLibraryFiles(graph, new Map(), new Map(), {
      plannedPath: '/b/doc.fig',
      restoredPath: null
    })

    expect(pathOf(graph, 'kit')).toBe('/b/kit.fig')
  })
})

describe('a library file located for a document', () => {
  test('is a change the document saves', () => {
    const editor = createEditorStore(new SceneGraph())
    usingFile(editor.graph, 'kit', 'kit.fig')
    editor.markDocumentSaved()

    placeLibraryFile(editor, 'kit', { path: '/elsewhere/kit.fig' })

    expect(pathOf(editor.graph, 'kit')).toBe('/elsewhere/kit.fig')
    expect(editor.hasUnsavedChanges()).toBe(true)
    editor.dispose()
  })
})
