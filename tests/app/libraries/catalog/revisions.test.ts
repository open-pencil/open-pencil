import { describe, expect, test } from 'bun:test'

import { MemoryLibraryCatalog, type LibraryCatalog } from '@open-pencil/core/library'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createDeferred } from '@open-pencil/std/async'

import { LibraryRevisions } from '@/app/libraries/catalog/revisions'

/** A catalog of one library whose reads wait for `release`, and how often each was asked. */
async function slowCatalog() {
  const library = new MemoryLibraryCatalog()
  const graph = new SceneGraph()
  graph.createNode('COMPONENT', graph.getPages()[0].id, { name: 'Button', componentKey: 'button' })
  const { manifest } = await library.publishRevision({ libraryId: 'kit', name: 'Kit', graph })
  const gate = createDeferred<undefined>()
  const asked: Array<string | undefined> = []
  const catalog: LibraryCatalog = {
    listLibraries: () => library.listLibraries(),
    publishRevision: (input) => library.publishRevision(input),
    async getRevision(libraryId, revisionId) {
      asked.push(revisionId)
      await gate.promise
      return library.getRevision(libraryId, revisionId)
    }
  }
  return { catalog, revisionId: manifest.revisionId, gate, asked }
}

describe('reading library revisions', () => {
  test('reads a revision once for callers that ask while it loads and after', async () => {
    const { catalog, revisionId, gate, asked } = await slowCatalog()
    const revisions = new LibraryRevisions()
    const reads = [1, 2, 3].map(() => revisions.read(catalog, 'kit', revisionId))
    gate.resolve(undefined)

    const [first, ...others] = await Promise.all(reads)
    for (const other of others) expect(other).toBe(first)
    expect(await revisions.read(catalog, 'kit', revisionId)).toBe(first)
    expect(asked).toEqual([revisionId])
  })

  test('reads again after a read that failed', async () => {
    const { catalog, revisionId, gate, asked } = await slowCatalog()
    const revisions = new LibraryRevisions()
    const reads = [1, 2].map(() => revisions.read(catalog, 'kit', revisionId))
    gate.reject(new Error('offline'))
    const results = await Promise.allSettled(reads)
    expect(results.map((result) => result.status)).toEqual(['rejected', 'rejected'])
    expect(asked).toHaveLength(1)

    await expect(revisions.read(catalog, 'kit', revisionId)).rejects.toThrow('offline')
    expect(asked).toHaveLength(2)
  })

  test('reads through each catalog on its own, so one that fails leaves the other', async () => {
    const failing = await slowCatalog()
    const working = await slowCatalog()
    const revisions = new LibraryRevisions()
    const failed = revisions.read(failing.catalog, 'kit', working.revisionId)
    const read = revisions.read(working.catalog, 'kit', working.revisionId)
    failing.gate.reject(new Error('no access'))
    working.gate.resolve(undefined)

    await expect(failed).rejects.toThrow('no access')
    expect((await read).manifest.revisionId).toBe(working.revisionId)
  })

  test('asks for the latest version each time, which can change', async () => {
    const { catalog, gate, asked } = await slowCatalog()
    const revisions = new LibraryRevisions()
    gate.resolve(undefined)
    await Promise.all([revisions.read(catalog, 'kit'), revisions.read(catalog, 'kit')])
    expect(asked).toEqual([undefined, undefined])
  })
})
