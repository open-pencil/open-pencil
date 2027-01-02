import { expect, test } from 'bun:test'

import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'

import {
  layerNamed,
  named,
  pageOf,
  saved,
  withFileTabs,
  type FileTab
} from '#tests/helpers/collab/file-room'

/** Parts holds a Button with an Icon inside; Uses, which no tab loads on opening, a use of it. */
async function kitFile(): Promise<Uint8Array> {
  await initCodec()
  const graph = new SceneGraph()
  const [parts] = graph.getPages()
  graph.updateNode(parts.id, { name: 'Parts' })
  const icon = graph.createNode('COMPONENT', parts.id, { name: 'Icon' })
  const button = graph.createNode('COMPONENT', parts.id, { name: 'Button' })
  graph.createNode('TEXT', button.id, { name: 'Label', text: 'old' })
  graph.createInstance(icon.id, button.id, { name: 'Nested' })
  graph.addPage('Cover')
  graph.createInstance(button.id, graph.addPage('Uses').id, { name: 'Use' })
  return exportFigFile(graph)
}

const labels = async (tab: FileTab): Promise<string[]> =>
  named(await saved(tab), 'Label').map(({ text }) => text)

const DELETES: Array<[string, (tab: FileTab) => unknown]> = [
  [
    'a component',
    ({ store }) => {
      const [button] = named(store.graph, 'Button')
      store.select([button.id])
      store.deleteSelected()
    }
  ],
  ['its page', (tab) => tab.store.deletePage(pageOf(tab, 'Parts'))]
]

for (const [what, deleteIt] of DELETES) {
  for (const late of [false, true]) {
    const peer = late ? 'a peer that joins after' : 'a peer'
    test(`${peer} keeps the edits of ${what} deleted before the page using it loads, and its undo`, async () => {
      await withFileTabs(await kitFile(), async (open, settle) => {
        const first = await open()
        const early = late ? undefined : await open()
        first.store.updateNodeWithUndo(layerNamed(first, 'Label').id, { text: 'new' }, 'Edit text')
        await settle()
        await deleteIt(first)
        await settle()
        const second = early ?? (await open())
        await settle()
        expect(await labels(first)).toEqual(['new', 'new'])
        expect(await labels(second)).toEqual(['new', 'new'])

        await second.store.loadPageNodes(pageOf(second, 'Uses'))
        await settle()
        first.store.undo.undo()
        await settle()
        await first.store.loadPageNodes(pageOf(first, 'Uses'))
        await settle()
        for (const tab of [first, second]) {
          expect(await labels(tab)).toEqual(['new', 'new'])
          expect(named(tab.store.graph, 'Button')).toHaveLength(1)
          expect(layerNamed(tab, 'Button').parentId).toBe(pageOf(tab, 'Parts'))
        }
      })
    })
  }
}
