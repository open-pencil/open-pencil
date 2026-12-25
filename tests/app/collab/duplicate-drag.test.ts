import { describe, expect, test } from 'bun:test'

import type { SceneNode } from '@open-pencil/scene-graph'
import { getNodeOrThrow } from '@open-pencil/test-support/assert'

import { duplicateAndDrag, handleMoveMove, handleMoveUp } from '#vue/shared/input/move/drag'

import {
  expectSameLayerTree,
  settleGraphSync,
  withSyncedStores
} from '#tests/helpers/collab/synced-stores'

const TARGETS: [string, Partial<SceneNode>][] = [
  ['an auto layout row', { layoutMode: 'HORIZONTAL' }],
  ['a wrapped row', { layoutMode: 'HORIZONTAL', layoutWrap: 'WRAP' }],
  ['a grid', { layoutMode: 'GRID' }],
  ['a frame', {}]
]

async function settleAll() {
  for (let i = 0; i < 10; i++) {
    await settleGraphSync()
  }
}

describe('undoing an Alt drag of two layers takes the copies away for every peer', () => {
  test.each(TARGETS)('in %s', async (_name, props) => {
    await withSyncedStores(
      async (stores) => {
        const { hostStore, peerStore, hostSync } = stores
        const { graph } = hostStore
        const pageId = hostStore.state.currentPageId
        const size = { width: 40, height: 40 }
        const box = { x: 300, width: 160, height: 200 }
        const target = graph.createNode('FRAME', pageId, { ...box, ...props })
        const [first, second, third] = [0, 50, 100].map(
          (x) => graph.createNode('RECTANGLE', target.id, { x, ...size }).id
        )
        hostStore.runLayoutForNode(target.id)
        hostSync.syncAllNodesToYjs()
        await settleAll()
        const layerCount = async () => {
          await settleAll()
          return expectSameLayerTree(stores, [pageId]).size
        }
        const before = await layerCount()

        hostStore.select([first, second])
        const { drag } = duplicateAndDrag(320, 20, 320, 20, hostStore)
        handleMoveMove(drag, 430, 170, 430, 170, hostStore)
        handleMoveUp(drag, hostStore)
        expect(await layerCount()).toBe(before + 2)

        peerStore.graph.updateNode(third, { name: 'Renamed' })
        await settleAll()
        hostStore.undoAction()
        expect(await layerCount()).toBe(before)
        expect(getNodeOrThrow(graph, third).name).toBe('Renamed')
        hostStore.redoAction()
        expect(await layerCount()).toBe(before + 2)
      },
      { bindGraphEvents: true }
    )
  })
})
