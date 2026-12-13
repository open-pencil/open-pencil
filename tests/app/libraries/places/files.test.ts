import { describe, expect, test, vi } from 'bun:test'

import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { createLibraryRevision, writePublishedLibraryRevision } from '@open-pencil/core/library'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { asDouble } from '@open-pencil/test-support/doubles'

import { createEditorStore } from '@/app/editor/session'
import {
  keepPickedFile,
  libraryFileCatalog,
  libraryFileLocations,
  placeLibraryFile,
  rebaseLibraryFiles,
  restoreLibraryFiles
} from '@/app/libraries/places/files'
import * as handles from '@/app/libraries/places/handles'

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

/** A library file's bytes, published at `width`, after the version before it if any. */
async function libraryFile(width: number, previousRevisionId: string | null = null) {
  await initCodec()
  const graph = new SceneGraph()
  graph.createNode('COMPONENT', graph.getPages()[0].id, {
    name: 'Button',
    componentKey: 'b',
    width
  })
  const revision = await createLibraryRevision({
    libraryId: 'kit',
    name: 'Kit',
    graph,
    previousRevisionId,
    publishedAt: '2026-01-01T00:00:00.000Z'
  })
  writePublishedLibraryRevision(graph, revision)
  return { bytes: await exportFigFile(graph), revision }
}

describe('a library file a browser was given', () => {
  test('keeps what it read under the version of that very read', async () => {
    const first = await libraryFile(80)
    const next = await libraryFile(120, first.revision.manifest.revisionId)
    // Each read of the file is a snapshot; the second is taken after the file was replaced.
    const snapshots = [first.bytes, next.bytes]
    let current = first.bytes
    const snapshot = (bytes: Uint8Array) =>
      new File([new Uint8Array(bytes)], 'kit.fig', { lastModified: 1 })
    const handle = asDouble<FileSystemFileHandle>({
      kind: 'file',
      name: 'kit.fig',
      queryPermission: async () => 'granted' as const,
      getFile: async () => snapshot(snapshots.shift() ?? current)
    })
    vi.spyOn(handles, 'keptLibraryFile').mockResolvedValue({
      handle,
      summary: {
        libraryId: 'kit',
        name: 'Kit',
        latestRevisionId: '',
        publishedAt: '',
        assetCount: 1
      }
    })
    try {
      const editor = createEditorStore(new SceneGraph())
      const catalog = libraryFileCatalog(editor, { kind: 'file', path: 'kit.fig' }, 'kit')
      await catalog?.getRevision('kit')
      // The first file is put back as it was, with its time.
      current = first.bytes

      expect((await catalog?.getRevision('kit'))?.manifest.revisionId).toBe(
        first.revision.manifest.revisionId
      )
      editor.dispose()
    } finally {
      vi.restoreAllMocks()
    }
  })
})

describe('a library file given to a browser under a name it keeps for the library', () => {
  const summary = {
    libraryId: 'kit',
    name: 'Kit',
    latestRevisionId: 'r1',
    publishedAt: '',
    assetCount: 1
  }
  /** A file named kit.fig, readable unless `gone`. */
  function given(options: { gone?: boolean } = {}) {
    const handle: FileSystemFileHandle = asDouble<FileSystemFileHandle>({
      kind: 'file',
      name: 'kit.fig',
      isSameEntry: async (other: FileSystemHandle) => other === handle,
      getFile: async () => {
        if (options.gone) throw new DOMException('Gone', 'NotFoundError')
        return new File([], 'kit.fig')
      }
    })
    return handle
  }

  test('is refused when it is another file the browser still reads', async () => {
    const kept = given()
    vi.spyOn(handles, 'keptLibraryFile').mockResolvedValue({ handle: kept, summary })
    const keep = vi.spyOn(handles, 'keepLibraryFile').mockResolvedValue(undefined)
    try {
      await expect(keepPickedFile({ handle: given() }, summary)).rejects.toThrow('kit.fig')
      expect(keep).not.toHaveBeenCalled()
    } finally {
      vi.restoreAllMocks()
    }
  })

  test('is kept again when it is the same file', async () => {
    const kept = given()
    vi.spyOn(handles, 'keptLibraryFile').mockResolvedValue({ handle: kept, summary })
    const keep = vi.spyOn(handles, 'keepLibraryFile').mockResolvedValue(undefined)
    try {
      await keepPickedFile({ handle: kept }, summary)
      expect(keep).toHaveBeenCalledTimes(1)
    } finally {
      vi.restoreAllMocks()
    }
  })

  test('replaces a kept file the browser can no longer read', async () => {
    vi.spyOn(handles, 'keptLibraryFile').mockResolvedValue({
      handle: given({ gone: true }),
      summary
    })
    const keep = vi.spyOn(handles, 'keepLibraryFile').mockResolvedValue(undefined)
    try {
      await keepPickedFile({ handle: given() }, summary)
      expect(keep).toHaveBeenCalledTimes(1)
    } finally {
      vi.restoreAllMocks()
    }
  })
})
