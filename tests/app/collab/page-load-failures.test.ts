import { describe, expect, test } from 'bun:test'

import { createDeferred } from '@open-pencil/std/async'

import type { EditorStore } from '@/app/editor/session'

import {
  editsFile,
  layerNamed,
  layout,
  pageOf,
  saved,
  withFileTabs,
  type FileTab
} from '#tests/helpers/collab/file-room'

/**
 * Makes the editor's first `failures` page loads fail, as a file that cannot be read does;
 * `calls` counts the loads asked for.
 */
function failingLoads(failures: number) {
  const counted = { calls: 0 }
  return {
    counted,
    beforeJoin(store: EditorStore) {
      const load = store.loadPageNodes.bind(store)
      store.loadPageNodes = async (pageId) => {
        counted.calls++
        if (counted.calls <= failures) throw new Error('The page could not be read')
        return load(pageId)
      }
    }
  }
}

const EDITS: Record<string, (first: FileTab) => void> = {
  deleted: (first) => first.store.graph.deleteNode(layerNamed(first, 'Card').id),
  renamed: (first) =>
    first.store.graph.updateNode(layerNamed(first, 'Card').id, { name: 'Renamed' }),
  moved: (first) =>
    first.store.graph.reparentNode(layerNamed(first, 'Card').id, pageOf(first, 'Cover')),
  reordered: (first) =>
    first.store.graph.insertChildAt(layerNamed(first, 'Card').id, pageOf(first, 'Screens'), 0)
}

describe('a page load that fails for a peer’s edit', () => {
  for (const [kind, edit] of Object.entries(EDITS)) {
    test(`is tried again when the room next changes, a layer ${kind}`, async () => {
      await withFileTabs(await editsFile(), async (open, settle) => {
        const first = await open()
        const second = await open({ beforeJoin: failingLoads(1).beforeJoin })
        await first.store.loadPageNodes(pageOf(first, 'Screens'))
        await settle()
        edit(first)
        await settle()
        expect(second.loaded).toEqual([])
        // Something else changes in the room, on a page both have loaded.
        first.store.graph.updateNode(layerNamed(first, 'Title').id, { name: 'Heading' })
        await settle()

        expect(second.loaded).toEqual(['Screens'])
        expect(layout(await saved(second))).toEqual(layout(await saved(first)))
      })
    })
  }

  test('is tried again when another page loads', async () => {
    await withFileTabs(await editsFile(), async (open, settle) => {
      const first = await open()
      const second = await open({ beforeJoin: failingLoads(1).beforeJoin })
      await first.store.loadPageNodes(pageOf(first, 'Screens'))
      await settle()
      EDITS.deleted(first)
      await settle()
      const internal = second.store.graph.getPages(true).find((page) => page.internalOnly)
      await second.store.loadPageNodes(internal?.id ?? '')
      await settle()

      expect(second.loaded).toContain('Screens')
      expect(layout(await saved(second))).toEqual(layout(await saved(first)))
    })
  })

  test('that never succeeds is tried once per change in the room, not in a loop', async () => {
    await withFileTabs(await editsFile(), async (open, settle) => {
      const loads = failingLoads(Number.POSITIVE_INFINITY)
      const first = await open()
      const second = await open({ beforeJoin: loads.beforeJoin })
      await first.store.loadPageNodes(pageOf(first, 'Screens'))
      await settle()
      EDITS.deleted(first)
      await settle()
      expect(loads.counted.calls).toBe(1)
      const title = layerNamed(first, 'Title').id
      for (const name of ['Heading', 'Headline']) {
        first.store.graph.updateNode(title, { name })
        await settle()
      }

      expect(loads.counted.calls).toBe(3)
      expect(second.loaded).toEqual([])
    })
  })

  test('that ends with the page unloaded runs again when asked for meanwhile', async () => {
    await withFileTabs(await editsFile(), async (open, settle) => {
      const superseded = createDeferred<undefined>()
      let calls = 0
      const first = await open()
      const second = await open({
        beforeJoin(store) {
          const load = store.loadPageNodes.bind(store)
          store.loadPageNodes = async (pageId) => {
            calls++
            // The first load ends once another has run, with the page still in the file.
            if (calls === 1) return superseded.promise.then(() => undefined)
            return load(pageId)
          }
        }
      })
      await first.store.loadPageNodes(pageOf(first, 'Screens'))
      await settle()
      EDITS.deleted(first)
      await settle()
      const internal = second.store.graph.getPages(true).find((page) => page.internalOnly)
      await second.store.loadPageNodes(internal?.id ?? '')
      await settle()
      superseded.resolve(undefined)
      await settle()

      expect(second.loaded).toContain('Screens')
      expect(layout(await saved(second))).toEqual(layout(await saved(first)))
    })
  })
})
