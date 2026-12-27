import { describe, expect, test } from 'bun:test'

import { publishExampleLibrary, type LibraryClient } from '#cloud-examples/library'

import type { CloudLibrary, PublishLibraryInput } from '@open-pencil/cloud/contract'
import { renderJSX } from '@open-pencil/core/design-jsx'
import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { SceneGraph } from '@open-pencil/scene-graph'

const WORKSPACE = '0f6b1c1e-6a8e-4b8e-9a4f-3c2d1e0f9a8b'
const NOW = '2026-12-01T00:00:00.000Z'

/** A file of one component, as an example a library is published from holds. */
async function kitFile(): Promise<Uint8Array> {
  const graph = new SceneGraph()
  await renderJSX(graph, '<Component name="Badge" w={64} h={24} bg="#111" rounded={6} />')
  return exportFigFile(graph)
}

/** A Cloud server's libraries in memory: what the store was sent and what each publish recorded. */
function fakeLibraries() {
  const libraries: CloudLibrary[] = []
  const published: (PublishLibraryInput & { documentId: string; versionId: string })[] = []
  const stored = new Map<string, Uint8Array>()
  const cloud: LibraryClient = {
    async listWorkspaceLibraries() {
      return libraries.map((library) => ({ ...library }))
    },
    async createLibraryUpload() {
      const id = crypto.randomUUID()
      return {
        id,
        upload: {
          kind: 'single',
          url: `https://store.example/${id}`,
          method: 'PUT',
          headers: {},
          expiresAt: NOW
        }
      }
    },
    async publishLibrary(documentId, versionId, input) {
      published.push({ ...input, documentId, versionId })
      const library: CloudLibrary = {
        ...input.library,
        publishedAt: NOW,
        documentId,
        versionId,
        available: true
      }
      const index = libraries.findIndex((entry) => entry.libraryId === library.libraryId)
      if (index === -1) libraries.push(library)
      else libraries[index] = library
      return library
    }
  }
  const objectFetch = async (input: string | URL | Request, init?: RequestInit) => {
    stored.set(String(input), new Uint8Array(await new Response(init?.body).arrayBuffer()))
    return new Response(null, { status: 200 })
  }
  return { cloud, published, stored, objectFetch }
}

describe('an example published as a library', () => {
  test('is published on the release’s version once, and the next follows it', async () => {
    const server = fakeLibraries()
    const bytes = await kitFile()
    const documentId = crypto.randomUUID()
    const publish = (versionId: string) =>
      publishExampleLibrary({
        cloud: server.cloud,
        workspaceId: WORKSPACE,
        documentId,
        versionId,
        libraryId: 'shadcn-ui',
        name: 'shadcn/ui',
        bytes,
        objectFetch: server.objectFetch
      })
    const first = crypto.randomUUID()
    expect(await publish(first)).toBe('published')
    expect(await publish(first)).toBe('existing')
    expect(await publish(crypto.randomUUID())).toBe('published')

    const [initial, next] = server.published
    expect(initial?.library).toMatchObject({
      libraryId: 'shadcn-ui',
      name: 'shadcn/ui',
      previousRevisionId: null,
      assetCount: 1
    })
    expect(next?.library.previousRevisionId).toBe(initial?.library.revisionId)
    // The file the store got is the revision the editor would build, with a drawn thumbnail.
    const [file] = server.stored.values()
    expect(new TextDecoder().decode(file)).toContain('"thumbnail"')
  })

  test('refuses an ID another gallery document publishes', async () => {
    const server = fakeLibraries()
    const bytes = await kitFile()
    const publish = (documentId: string) =>
      publishExampleLibrary({
        cloud: server.cloud,
        workspaceId: WORKSPACE,
        documentId,
        versionId: crypto.randomUUID(),
        libraryId: 'shadcn-ui',
        name: 'shadcn/ui',
        bytes,
        objectFetch: server.objectFetch
      })
    await publish(crypto.randomUUID())
    const refused = await publish(crypto.randomUUID()).catch(String)
    expect(refused).toContain('another gallery document’s')
  })
})
