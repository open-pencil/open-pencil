import type { Page } from '@playwright/test'

import { cloudChecksum } from '@open-pencil/cloud/client'
import { CLOUD_DISCOVERY_PATH, type CommunityLibrary } from '@open-pencil/cloud/contract'
import { createLibraryRevision } from '@open-pencil/core/library'
import { SceneGraph } from '@open-pencil/scene-graph'

import { encodeLibraryRevisionFile } from '@/app/libraries/catalog/file'
import { OFFICIAL_CLOUD_URL } from '@/constants'

import { cloudDiscoveryFixture } from '#tests/helpers/cloud/discovery'

const GALLERY_DOCUMENT = '6f1c2e0a-4b7d-4e8a-9c3f-2d1b0a9e8f7c'
const GALLERY_VERSION = '0a9e8f7c-2d1b-4c3f-8e8a-4b7d6f1c2e0a'
const PUBLISHED_AT = '2026-12-01T00:00:00.000Z'

/** A one-component kit, as a gallery example published as a library holds. */
function kitGraph(): SceneGraph {
  const graph = new SceneGraph()
  graph.createNode('COMPONENT', graph.getPages()[0].id, {
    name: 'Badge',
    componentKey: 'badge',
    width: 64,
    height: 24,
    cornerRadius: 6,
    fills: [
      {
        type: 'SOLID',
        color: { r: 0.07, g: 0.07, b: 0.07, a: 1 },
        opacity: 1,
        visible: true,
        blendMode: 'NORMAL'
      }
    ]
  })
  return graph
}

/**
 * Answers for the official Cloud server's community gallery, publishing `shadcn-ui` with one
 * component, as anyone reads it: no account, and any origin. Returns the requests it had no
 * answer for, which a test expects to be only those of Cloud's other features.
 */
export async function serveCommunityLibrary(page: Page): Promise<{ unanswered: string[] }> {
  const origin = new URL(OFFICIAL_CLOUD_URL).origin
  const discovery = {
    ...cloudDiscoveryFixture(origin),
    community: { workspaceId: crypto.randomUUID() }
  }
  const revision = await createLibraryRevision({
    libraryId: 'shadcn-ui',
    name: 'shadcn/ui',
    graph: kitGraph(),
    publishedAt: PUBLISHED_AT
  })
  const bytes = encodeLibraryRevisionFile(revision)
  const checksum = await cloudChecksum(bytes)
  const library: CommunityLibrary = {
    libraryId: 'shadcn-ui',
    revisionId: revision.manifest.revisionId,
    name: 'shadcn/ui',
    assetCount: revision.manifest.assets.length,
    publishedAt: PUBLISHED_AT,
    documentId: GALLERY_DOCUMENT,
    versionId: GALLERY_VERSION,
    available: true,
    license: 'MIT'
  }
  const api = new URL(discovery.apiURL).pathname
  const answers: Record<string, () => unknown> = {
    [CLOUD_DISCOVERY_PATH]: () => discovery,
    [`${api}/community/libraries`]: () => ({ libraries: [library] }),
    [`${api}/community/libraries/shadcn-ui`]: () => ({
      library,
      checksum,
      byteSize: bytes.byteLength,
      download: {
        url: `${origin}/storage/private`,
        method: 'GET',
        headers: {},
        expiresAt: '2027-01-01T00:00:00.000Z'
      }
    })
  }
  const unanswered: string[] = []
  const headers = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=300' }
  await page.route(`${origin}/**`, async (route) => {
    const url = new URL(route.request().url())
    if (
      url.pathname === `${api}/community/${GALLERY_DOCUMENT}/objects` &&
      url.searchParams.get('checksum') === checksum &&
      url.searchParams.get('version') === GALLERY_VERSION
    ) {
      return route.fulfill({ headers, body: Buffer.from(bytes) })
    }
    const answer = answers[url.pathname]
    if (!answer) {
      unanswered.push(url.pathname)
      return route.fulfill({ status: 404, headers, json: { error: { code: 'not_found' } } })
    }
    return route.fulfill({ headers, json: answer() })
  })
  return { unanswered }
}

/** The components the page's instances are of, by name, in the order the graph holds them. */
export function instanceComponentNames(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    return [...store.graph.getAllNodes()].flatMap((node) => {
      if (node.type !== 'INSTANCE' || !node.componentId) return []
      return [store.graph.getNode(node.componentId)?.name ?? '']
    })
  })
}
