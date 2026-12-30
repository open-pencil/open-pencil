import { afterEach, beforeAll, expect, test } from 'bun:test'

import { createEditorWithRenderer } from '#core-tests/helpers/flatten'
import { disposeEditors } from '#core-tests/helpers/open-editor'

import { type CodeComponentRender, setCodeInstanceLayers } from '@open-pencil/core/code-components'
import { computeAllLayouts } from '@open-pencil/core/layout'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import type { NodeType, SceneGraph } from '@open-pencil/scene-graph'
import {
  type CodeComponent,
  createCodeInstance,
  withCodeSlot
} from '@open-pencil/scene-graph/code-components'
import { expectDefined, getNodeOrThrow } from '@open-pencil/test-support/assert'
import { makeSceneGraph } from '@open-pencil/test-support/scene'

import { exportFigFile, parseFigFile } from '#core/io/formats/fig'

const FIXED_ROW = {
  layoutMode: 'HORIZONTAL',
  primaryAxisSizing: 'FIXED',
  counterAxisSizing: 'FIXED'
} as const

const CARD: CodeComponent = {
  framework: 'react',
  filename: 'Card.tsx',
  source: 'export default ({ children }) => <div>{children}</div>',
  props: {}
}

beforeAll(initCodec)
afterEach(disposeEditors)

function rendered(name: string, width: number): CodeComponentRender {
  const layers = makeSceneGraph()
  layers.createNode('FRAME', layers.getPages()[0].id, { name, width, height: 60 })
  return { layers, props: [] }
}

/** A row of a badge and a code component with a badge in its slot, placed with a wider badge. */
async function placedRowWithCode() {
  const { editor } = await createEditorWithRenderer()
  const { graph } = editor
  const page = editor.state.currentPageId
  const badge = (name: string, width: number) => {
    const id = graph.createNode('COMPONENT', page, { name, width, height: 20, ...FIXED_ROW }).id
    graph.createNode('RECTANGLE', id, { name: 'Ink', width: 8, height: 8 })
    return id
  }
  const small = badge('Small', 32)
  const wide = badge('Wide', 96)
  const row = graph.createNode('COMPONENT', page, {
    name: 'Row',
    width: 500,
    height: 80,
    ...FIXED_ROW
  }).id
  const dot = graph.createNode('ELLIPSE', row, { name: 'Dot', width: 20, height: 20 }).id
  graph.createInstance(small, row, { name: 'Tag' })
  const card = createCodeInstance(graph, row, CARD).id
  const slotted = expectDefined(graph.createInstance(small, card, { name: 'Slotted' }), 'slotted')
  graph.updateNode(slotted.id, { pluginData: withCodeSlot(slotted, 'default') })
  setCodeInstanceLayers(graph, card, rendered('First', 120))
  graph.syncInstances(row)
  const placed = expectDefined(
    graph.createInstance(row, graph.addPage('Screens').id, { name: 'Placed' }),
    'placed'
  )
  graph.swapInstanceComponent(graph.getChildren(placed.id)[1].id, wide)
  computeAllLayouts(graph)
  return { editor, graph, dot, card, placed: placed.id, mains: [small, wide, row] }
}

interface ShownRow {
  dot: number
  tag: number
  card: [NodeType, number]
  drawn: [NodeType, number][]
}

function shownIn(graph: SceneGraph, placedId: string): ShownRow {
  const [dot, tag, card] = graph.getChildren(placedId)
  return {
    dot: dot.opacity,
    tag: tag.width,
    card: [card.type, card.width],
    drawn: graph.getChildren(card.id).map((layer) => [layer.type, layer.width])
  }
}

test.each(['flattenSelected', 'deleteSelected'] as const)(
  'after %s of its components a placed row keeps its sizes and follows their edits',
  async (remove) => {
    const { editor, graph, dot, card, placed, mains } = await placedRowWithCode()
    const expectShown = async (opacity: number, width: number) => {
      await Promise.resolve()
      const shown: ShownRow = {
        dot: opacity,
        tag: 96,
        card: ['COMPONENT_RENDER', width],
        drawn: [
          ['FRAME', width],
          ['INSTANCE', 32]
        ]
      }
      expect(shownIn(graph, placed)).toEqual(shown)
      const reopened = await parseFigFile(await exportFigFile(graph))
      const again = [...reopened.getAllNodes()].find((node) => node.name === 'Placed')
      expect(shownIn(reopened, expectDefined(again, 'Placed').id)).toEqual(shown)
    }
    await expectShown(1, 120)

    editor.select(mains)
    editor[remove]()
    expect(mains.map((id) => getNodeOrThrow(graph, id).deletedFrom.length)).toEqual([1, 1, 1])
    await expectShown(1, 120)

    editor.updateNodeWithUndo(dot, { opacity: 0.5 })
    await expectShown(0.5, 120)
    editor.recordEdit({ label: 'Draw', selection: 'keep' }, () => {
      setCodeInstanceLayers(graph, card, rendered('Second', 140))
    })
    await expectShown(0.5, 140)

    for (let step = 0; step < 3; step++) {
      editor.undo.undo()
    }
    expect(mains.map((id) => getNodeOrThrow(graph, id).deletedFrom)).toEqual([[], [], []])
    await expectShown(1, 120)
    for (let step = 0; step < 3; step++) {
      editor.undo.redo()
    }
    await expectShown(0.5, 140)
  }
)
