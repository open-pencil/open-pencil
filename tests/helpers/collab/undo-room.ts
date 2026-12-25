import { expect } from 'bun:test'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined, getNodeOrThrow } from '@open-pencil/test-support/assert'

import {
  expectSameLayerTree,
  settleGraphSync,
  withSyncedStores,
  type SyncedStores
} from './synced-stores'

/** Lets component syncs, the edits they make, and the room's replies run out. */
export async function settleAll() {
  for (let i = 0; i < 10; i++) {
    await settleGraphSync()
  }
}

/** The page and layers under it by name, an instance with the main component it follows. */
function outline(graph: SceneGraph, id: string): string {
  const node = getNodeOrThrow(graph, id)
  const main = node.componentId ? `=${graph.getNode(node.componentId)?.name ?? 'nothing'}` : ''
  const inside = node.childIds.map((childId) => outline(graph, childId)).join(' ')
  return `${node.name}${main}${inside && `(${inside})`}`
}

export const visiblePages = (graph: SceneGraph) =>
  graph.getPages().map((page) => outline(graph, page.id))

export const hiddenLayers = (graph: SceneGraph) =>
  graph
    .getPages(true)
    .filter((page) => page.internalOnly)
    .flatMap((page) => page.childIds.map((id) => outline(graph, id)))

/** How each visible layer looks and what it links to, which people and files must agree on. */
function looks(graph: SceneGraph): string[] {
  return graph.getPages().flatMap((page) =>
    graph.flattenTree(page.id).map(({ node, depth }) => {
      const { name, type, x, y, width, height, opacity, visible, locked } = node
      const main = type === 'INSTANCE' && node.componentId ? graph.getNode(node.componentId) : null
      const link = main?.name ?? null
      return JSON.stringify([
        depth,
        name,
        type,
        x,
        y,
        width,
        height,
        opacity,
        visible,
        locked,
        link
      ])
    })
  )
}

export async function reopened(graph: SceneGraph): Promise<SceneGraph> {
  const bytes = await exportFigFile(graph)
  return parseFigFile(bytes.slice().buffer as ArrayBuffer, { populate: 'all' })
}

function room(stores: SyncedStores) {
  const { hostStore: ann, peerStore: ben, hostSync } = stores
  const pageId = ann.state.currentPageId
  const screensId = ann.graph.addPage('Screens').id

  /** What both people see, which a save must keep; a reader leaves out hidden variants not used. */
  const seen = async (readBack?: string[]) => {
    await settleAll()
    expectSameLayerTree(
      stores,
      ann.graph.getPages(true).map((page) => page.id)
    )
    expect(looks(ben.graph)).toEqual(looks(ann.graph))
    const file = await reopened(ann.graph)
    expect(looks(file)).toEqual(looks(ann.graph))
    expect(visiblePages(file)).toEqual(visiblePages(ann.graph))
    expect(hiddenLayers(file)).toEqual(readBack ?? hiddenLayers(ann.graph))
    return { pages: visiblePages(ann.graph), hidden: hiddenLayers(ann.graph) }
  }
  const share = async () => {
    hostSync.syncAllNodesToYjs()
    await settleAll()
  }
  const place = async (mainId: string, parentId: string, name = 'Use') => {
    await settleAll()
    const use = ben.recordEdit({ label: 'Place' }, () =>
      ben.graph.createInstance(mainId, parentId, { name, x: 300 })
    )
    await settleAll()
    return expectDefined(use, 'instance').id
  }
  return { ann, ben, graph: ann.graph, pageId, screensId, seen, share, place }
}

export type Room = ReturnType<typeof room>

export const withRoom = (run: (room: Room) => Promise<void>) =>
  withSyncedStores(
    async (stores) => {
      const opened = room(stores)
      await opened.share()
      await run(opened)
    },
    { bindGraphEvents: true }
  )
