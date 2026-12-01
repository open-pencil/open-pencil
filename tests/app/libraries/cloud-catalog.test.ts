import { describe, expect, test } from 'bun:test'

import { uniq } from 'es-toolkit'

import { cloudChecksum, type CloudObjectFetch } from '@open-pencil/cloud/client'
import type { CloudLibrary } from '@open-pencil/cloud/contract'
import {
  LibraryRevisionConflictError,
  LibraryRevisionIntegrityError
} from '@open-pencil/core/library'
import { SceneGraph } from '@open-pencil/scene-graph'

import {
  CloudLibraryCatalog,
  CloudLibraryTakenError,
  type CloudLibraryCatalogTarget
} from '@/app/libraries/catalog/cloud'

const WORKSPACE = 'workspace'
const EXPIRES = '2027-01-01T00:00:00.000Z'

/** A Cloud workspace as its library routes answer, with an object store behind them. */
function memoryWorkspace() {
  const objects = new Map<string, Uint8Array>()
  const uploads = new Map<string, { checksum: string; key: string }>()
  const published: (CloudLibrary & { key: string; checksum: string; byteSize: number })[] = []
  const objectFetch: CloudObjectFetch = async (url, init) => {
    if (init.method === 'PUT') {
      objects.set(url, new Uint8Array(await new Response(init.body).arrayBuffer()))
      return new Response(null, { status: 200 })
    }
    const bytes = objects.get(url)
    return bytes ? new Response(bytes.slice()) : new Response(null, { status: 404 })
  }
  const newest = (libraryId: string) =>
    published.findLast((library) => library.libraryId === libraryId)
  const client: CloudLibraryCatalogTarget['client'] = {
    async listWorkspaceLibraries() {
      const ids = uniq(published.map((library) => library.libraryId))
      return ids.flatMap((id) => newest(id) ?? [])
    },
    async getWorkspaceLibrary(_workspaceId, libraryId, revisionId) {
      const library = revisionId
        ? published.find((item) => item.libraryId === libraryId && item.revisionId === revisionId)
        : newest(libraryId)
      if (!library) throw new Error('not found')
      return {
        library,
        checksum: library.checksum,
        byteSize: library.byteSize,
        download: { url: library.key, method: 'GET', headers: {}, expiresAt: EXPIRES }
      }
    },
    async createLibraryUpload(documentId, input) {
      const id = crypto.randomUUID()
      const key = `https://objects.example.com/${documentId}/${id}.json`
      uploads.set(id, { checksum: input.checksum, key })
      return {
        id,
        upload: { kind: 'single', url: key, method: 'PUT', headers: {}, expiresAt: EXPIRES }
      }
    },
    async publishLibrary(documentId, versionId, input) {
      const upload = uploads.get(input.uploadId)
      const bytes = upload && objects.get(upload.key)
      if (!upload || !bytes || (await cloudChecksum(bytes)) !== input.checksum) {
        throw new Error('invalid upload')
      }
      const library = {
        ...input.library,
        publishedAt: EXPIRES,
        documentId,
        versionId,
        key: upload.key,
        checksum: input.checksum,
        byteSize: bytes.byteLength
      }
      published.push(library)
      return library
    }
  }
  return { client, objectFetch, objects, published }
}

function sourceGraph() {
  const graph = new SceneGraph()
  graph.createNode('COMPONENT', graph.getPages()[0].id, { name: 'Button', componentKey: 'button' })
  return graph
}

/** A catalog publishing from `documentId`, recording each version it names. */
function catalogFor(workspace: ReturnType<typeof memoryWorkspace>, documentId: string) {
  const named: string[] = []
  const catalog = new CloudLibraryCatalog({
    client: workspace.client,
    workspaceId: WORKSPACE,
    objectFetch: workspace.objectFetch,
    publisher: {
      documentId,
      async nameVersion(input) {
        named.push(input.name)
        return { id: crypto.randomUUID() }
      }
    }
  })
  return { catalog, named }
}

describe('Cloud library catalog', () => {
  test('publishes a revision on a version it names, and reads back the revision', async () => {
    const workspace = memoryWorkspace()
    const { catalog, named } = catalogFor(workspace, 'brand-document')
    const revision = await catalog.publishRevision({
      libraryId: 'design-system',
      name: 'Design system',
      graph: sourceGraph(),
      publishedAt: '2026-01-01T00:00:00.000Z'
    })

    expect(named).toEqual(['Design system'])
    expect(workspace.published).toMatchObject([
      {
        libraryId: 'design-system',
        revisionId: revision.manifest.revisionId,
        previousRevisionId: null,
        assetCount: 1,
        documentId: 'brand-document'
      }
    ])
    expect(await catalog.listLibraries()).toMatchObject([
      { libraryId: 'design-system', latestRevisionId: revision.manifest.revisionId }
    ])
    const restored = await catalog.getRevision('design-system')
    expect(restored.manifest).toEqual(revision.manifest)
    expect([...restored.graph.getAllNodes()].some((node) => node.componentKey === 'button')).toBe(
      true
    )
  })

  test('names no version for a publication the workspace refuses', async () => {
    const workspace = memoryWorkspace()
    const { catalog } = catalogFor(workspace, 'brand-document')
    await catalog.publishRevision({
      libraryId: 'design-system',
      name: 'Design system',
      graph: sourceGraph()
    })

    const other = catalogFor(workspace, 'copy-of-brand')
    await expect(
      other.catalog.publishRevision({
        libraryId: 'design-system',
        name: 'Design system',
        graph: sourceGraph()
      })
    ).rejects.toBeInstanceOf(CloudLibraryTakenError)

    const stale = catalogFor(workspace, 'brand-document')
    await expect(
      stale.catalog.publishRevision({
        libraryId: 'design-system',
        name: 'Design system',
        graph: sourceGraph(),
        previousRevisionId: null
      })
    ).rejects.toBeInstanceOf(LibraryRevisionConflictError)
    expect([...other.named, ...stale.named]).toEqual([])
  })

  test('reports a file that is not what the workspace recorded as corrupt', async () => {
    const workspace = memoryWorkspace()
    const { catalog } = catalogFor(workspace, 'brand-document')
    await catalog.publishRevision({
      libraryId: 'design-system',
      name: 'Design system',
      graph: sourceGraph()
    })
    const [key] = workspace.objects.keys()
    workspace.objects.set(key, new TextEncoder().encode('{}'))

    await expect(catalog.getRevision('design-system')).rejects.toBeInstanceOf(
      LibraryRevisionIntegrityError
    )
  })
})
