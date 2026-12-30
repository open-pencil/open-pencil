import { afterEach, describe, expect, test, vi } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'

import { createFileGuard } from '@/app/document/io/source/guard'
import * as sourceModified from '@/app/document/io/source/modified'
import { FileChangedOnDiskError } from '@/app/document/io/source/modified'

afterEach(() => vi.restoreAllMocks())

/** A document open from `/a.fig`, with the time each file has on disk. */
function openDocument(modified: number | null) {
  const disk: Record<string, number | null> = { '/a.fig': 1, '/b.fig': 1 }
  vi.spyOn(sourceModified, 'readFileModified').mockImplementation(
    async ({ path }) => disk[path ?? ''] ?? null
  )
  const document = { path: '/a.fig', graph: new SceneGraph(), modified }
  const guard = createFileGuard({
    sourceFile: () => ({ path: document.path, handle: null }),
    getGraph: () => document.graph,
    getSourceModified: () => document.modified,
    pauseAutosave: () => undefined
  })
  /** Reads `path` into the tab, as a reload or opening another file does. */
  const read = (path: string) =>
    Object.assign(document, { path, graph: new SceneGraph(), modified: disk[path] })
  return { disk, guard, read }
}

describe('a save whose document was replaced meanwhile', () => {
  test('writes the same file while it is as the save found it', async () => {
    const { guard, read } = openDocument(1)
    const save = guard.guardSave()
    read('/a.fig')
    await save()()
  })

  test.each([1, null])('is refused once the file changed, its time read as %p', async (known) => {
    const { disk, guard, read } = openDocument(known)
    const save = guard.guardSave()
    disk['/a.fig'] = 2
    read('/a.fig')
    await expect(save()()).rejects.toBeInstanceOf(FileChangedOnDiskError)
  })

  test('is refused after its file was chosen too, when its time was unknown', async () => {
    const { guard, read } = openDocument(null)
    const check = guard.guardSave()()
    read('/a.fig')
    await expect(check()).rejects.toBeInstanceOf(FileChangedOnDiskError)
  })

  test.each([1, null])('never lands on the file opened in its place (%p)', async (known) => {
    const { guard, read } = openDocument(known)
    const save = guard.guardSave()
    read('/b.fig')
    await expect(save()()).rejects.toBeInstanceOf(FileChangedOnDiskError)
  })

  test('still writes its own file when another is opened in the tab', async () => {
    const { guard, read } = openDocument(1)
    const check = guard.guardSave()()
    read('/b.fig')
    await check()
  })
})
