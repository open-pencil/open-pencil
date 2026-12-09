import { afterEach, expect, test } from 'bun:test'

import { readSpecMarkdown } from '@open-pencil/core/specs'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { readSpecBlock } from '@open-pencil/scene-graph/specs'
import { expectDefined, getNodeOrThrow } from '@open-pencil/test-support/assert'

import { runCleanups, until } from '#tests/helpers/collab/cloud'
import { withSyncedStores } from '#tests/helpers/collab/synced-stores'
import { connectYDocs } from '#tests/helpers/yjs'

afterEach(runCleanups)

function specOf(graph: SceneGraph) {
  const spec = [...graph.getAllNodes()].find((node) => node.type === 'SPEC')
  return expectDefined(spec, 'the spec')
}

/** The block's text, once the Markdown it records says the same, as Comark writes it. */
function settledText(graph: SceneGraph, id: string): string | null {
  const node = graph.getNode(id)
  if (!node) return null
  return readSpecBlock(node)?.source === node.text ? node.text : null
}

test('two people typing into one spec block at once both keep their words', async () => {
  await withSyncedStores(
    async ({ hostStore, peerStore, hostSync, hostDoc, peerDoc, disconnectYDocs }) => {
      const pageId = expectDefined(hostStore.graph.getPages()[0], 'first page').id
      await hostStore.placeSpecMarkdown(pageId, { x: 0, y: 0 }, '# Title\n\nPay now\n')
      hostSync.syncAllNodesToYjs()
      const block = expectDefined(
        hostStore.graph.getChildren(specOf(hostStore.graph).id)[1],
        'the paragraph'
      )
      await until(() => settledText(peerStore.graph, block.id) === 'Pay now')

      expectDefined(disconnectYDocs, 'connected peers to disconnect')()
      hostStore.graph.updateNode(block.id, { text: 'Please pay now' })
      peerStore.graph.updateNode(block.id, { text: 'Pay now, today' })
      await until(
        () =>
          settledText(hostStore.graph, block.id) === 'Please pay now' &&
          settledText(peerStore.graph, block.id) === 'Pay now, today'
      )
      const disconnect = connectYDocs(hostDoc, peerDoc)
      try {
        const merged = 'Please pay now, today'
        await until(() =>
          [hostStore, peerStore].every((store) => settledText(store.graph, block.id) === merged)
        )
        for (const store of [hostStore, peerStore]) {
          expect(await readSpecMarkdown(store.graph, specOf(store.graph))).toBe(
            `# Title\n\n${merged}\n`
          )
        }
      } finally {
        disconnect()
      }
    },
    { bindGraphEvents: true }
  )
})

test("a collaborator's change arriving before typing here is recorded keeps the typed words", async () => {
  await withSyncedStores(
    async ({ hostStore, peerStore, hostSync }) => {
      const pageId = expectDefined(hostStore.graph.getPages()[0], 'first page').id
      await hostStore.placeSpecMarkdown(pageId, { x: 0, y: 0 }, '# Title\n\nPay now\n')
      hostSync.syncAllNodesToYjs()
      const block = expectDefined(
        hostStore.graph.getChildren(specOf(hostStore.graph).id)[1],
        'the paragraph'
      )
      await until(() => settledText(peerStore.graph, block.id) === 'Pay now')
      // The host types, and before Comark records it, the peer's edit of the block arrives.
      hostStore.graph.updateNode(block.id, { text: 'Please pay now' })
      peerStore.graph.updateNode(block.id, { text: 'Pay now, today' })
      await until(() => {
        const host = settledText(hostStore.graph, block.id)
        return host !== null && host === settledText(peerStore.graph, block.id)
      })
      // Both edits reached the displayed text before either was recorded, and that text syncs
      // whole, so the words kept are the host's; edits recorded apart merge in the test above.
      expect(getNodeOrThrow(hostStore.graph, block.id).text).toContain('Please')
    },
    { bindGraphEvents: true }
  )
})
