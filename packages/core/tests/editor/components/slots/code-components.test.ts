import { afterEach, describe, expect, test } from 'bun:test'

import {
  addComponentSet,
  CARD_DOCUMENTS,
  cardEditor,
  copied,
  disposeCardEditors,
  expectOneStep,
  firstPage,
  layerNamed,
  layersIn,
  outline,
  pageLayers,
  reopen,
  selectSlot,
  slotOf,
  wrapItem,
  type CardDocument
} from '#core-tests/helpers/slot-card'

import type { SceneGraph } from '@open-pencil/scene-graph'
import {
  codeSlotRows,
  createCodeInstance,
  withCodeSlot
} from '@open-pencil/scene-graph/code-components'

afterEach(disposeCardEditors)

/** Makes `name` content of the default slot of a code component `Code` under `parentId`. */
function putInCode(graph: SceneGraph, name: string, parentId = firstPage(graph)): void {
  const code = createCodeInstance(
    graph,
    parentId,
    {
      framework: 'vue',
      filename: 'Box.vue',
      source: '<template><div><slot /></div></template>',
      props: {}
    },
    { name: 'Code' }
  )
  const content = layerNamed(graph, name)
  graph.reparentNode(content.id, code.id)
  graph.updateNode(content.id, { pluginData: withCodeSlot(content, 'default') })
}

async function codeHolding(kind: CardDocument, name: string) {
  const editor = await cardEditor(kind)
  if (name === 'Wrap') wrapItem(editor)
  if (name === 'Set') addComponentSet(editor)
  putInCode(editor.graph, name)
  return { editor, graph: editor.graph }
}

/** The layers in the default slot of the code component under `rootId`. */
function codeSlot(graph: SceneGraph, rootId: string): string[] {
  const [row] = codeSlotRows(graph, layerNamed(graph, 'Code', rootId))
  return row.layerIds.flatMap((id) => {
    const node = graph.getNode(id)
    return node ? [`${node.type} ${node.name}`, ...layersIn(graph, id)] : []
  })
}

const HELD = [
  ['Item', ['COMPONENT Item'], ['INSTANCE Item']],
  ['Wrap', ['FRAME Wrap', 'COMPONENT Item'], ['FRAME Wrap', 'INSTANCE Item']]
] as const

describe.each(CARD_DOCUMENTS)(
  'a main component in the slot of a code component, %s document',
  (kind) => {
    test.each(HELD)('stays one on the page, held as %s', async (name, held) => {
      const { graph } = await codeHolding(kind, name)
      const opened = await reopen(graph)
      expect(codeSlot(opened, firstPage(opened))).toEqual([...held])
    })

    test.each(HELD)(
      'is an instance in a copy pasted into an instance, held as %s',
      async (name, held, shown) => {
        const { editor, graph } = await codeHolding(kind, name)
        const snapshot = await copied(editor, 'Code')
        selectSlot(editor)
        await expectOneStep(editor, () => editor.pasteSnapshot(snapshot))
        expect(codeSlot(graph, slotOf(graph).id)).toEqual([...shown])
        const opened = await reopen(graph)
        expect(codeSlot(opened, slotOf(opened).id)).toEqual([...shown])
        expect(outline(opened).slice(-held.length)).toEqual([...held])
      }
    )

    test('stays out of an instance when its code component is moved or cut into one', async () => {
      const { editor, graph } = await codeHolding(kind, 'Item')
      const page = pageLayers(graph)
      editor.reparentNodes([layerNamed(graph, 'Code').id], slotOf(graph).id)
      expect(pageLayers(graph)).toEqual(page)
      const snapshot = await copied(editor, 'Code')
      editor.deleteSelected()
      selectSlot(editor)
      await editor.pasteSnapshot(snapshot)
      expect(pageLayers(graph)).toContain('COMPONENT_RENDER Code')
      expect(layersIn(graph, slotOf(graph).id)).toEqual(['RECTANGLE Default'])
      expect(pageLayers(await reopen(graph))).toEqual(pageLayers(graph))
    })

    test('is an instance once an instance edits the slot that shows it', async () => {
      const { editor, graph } = await codeHolding(kind, 'Item')
      editor.reparentNodes([layerNamed(graph, 'Code').id], slotOf(graph, 'Card').id)
      editor.flushComponentSync()
      expect(codeSlot(graph, slotOf(graph).id)).toEqual(['COMPONENT Item'])
      editor.select([layerNamed(graph, 'Default', slotOf(graph).id).id])
      await expectOneStep(editor, () => editor.deleteSelected())
      const opened = await reopen(graph)
      expect(codeSlot(opened, slotOf(opened).id)).toEqual(['INSTANCE Item'])
      expect(codeSlot(opened, slotOf(opened, 'Card').id)).toEqual(['COMPONENT Item'])
    })

    test.each([
      ['Item', 'COMPONENT Item', ['INSTANCE Item']],
      ['Set', 'COMPONENT_SET Set', ['FRAME Set', 'INSTANCE State=On', 'INSTANCE State=Off']]
    ])(
      'left in an instance is saved on the page with a stand-in there: %s',
      async (name, main, standIn) => {
        const editor = await cardEditor(kind)
        const { graph } = editor
        if (name === 'Set') addComponentSet(editor)
        editor.select([layerNamed(graph, 'Default', slotOf(graph).id).id])
        editor.deleteSelected()
        putInCode(graph, name, slotOf(graph).id)
        const opened = await reopen(graph)
        expect(pageLayers(opened)).toContain(main)
        expect(codeSlot(opened, slotOf(opened).id)).toEqual(standIn)
      }
    )
  }
)
