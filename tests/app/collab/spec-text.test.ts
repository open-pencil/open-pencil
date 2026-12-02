import { expect, test } from 'bun:test'

import { readSpecMarkdown } from '@open-pencil/core/specs'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined, getNodeOrThrow } from '@open-pencil/test-support/assert'

import { settleGraphSync, withSyncedStores } from '#tests/helpers/collab/synced-stores'
import { connectYDocs } from '#tests/helpers/yjs'

/** Lets Comark write the blocks typed into, and the peers draw what arrives. */
async function settle() {
  for (let pass = 0; pass < 20; pass++) {
    await settleGraphSync()
    await new Promise((resolve) => {
      setTimeout(resolve, 5)
    })
  }
}

function specOf(graph: SceneGraph) {
  const spec = [...graph.getAllNodes()].find((node) => node.type === 'SPEC')
  return expectDefined(spec, 'the spec')
}

test('two people typing into one spec block at once both keep their words', async () => {
  await withSyncedStores(
    async ({ hostStore, peerStore, hostSync, hostDoc, peerDoc, disconnectYDocs }) => {
      const pageId = expectDefined(hostStore.graph.getPages()[0], 'first page').id
      await hostStore.placeSpecMarkdown(pageId, { x: 0, y: 0 }, '# Title\n\nPay now\n')
      hostSync.syncAllNodesToYjs()
      await settle()
      const block = expectDefined(
        hostStore.graph.getChildren(specOf(hostStore.graph).id)[1],
        'the paragraph'
      )
      expect(getNodeOrThrow(peerStore.graph, block.id).text).toBe('Pay now')

      expectDefined(disconnectYDocs, 'connected peers to disconnect')()
      hostStore.graph.updateNode(block.id, { text: 'Please pay now' })
      peerStore.graph.updateNode(block.id, { text: 'Pay now, today' })
      await settle()
      const disconnect = connectYDocs(hostDoc, peerDoc)
      try {
        await settle()
        for (const store of [hostStore, peerStore]) {
          expect(getNodeOrThrow(store.graph, block.id).text).toBe('Please pay now, today')
          expect(await readSpecMarkdown(store.graph, specOf(store.graph))).toBe(
            '# Title\n\nPlease pay now, today\n'
          )
        }
      } finally {
        disconnect()
      }
    },
    { bindGraphEvents: true }
  )
})
