import { afterEach, describe, expect, test } from 'bun:test'

import {
  createEditor,
  executeAtomicTool,
  ReadOnlyLibraryDefinitionError,
  type Editor
} from '@open-pencil/core'
import { FigmaAPI } from '@open-pencil/core/figma-api'
import { computeLayout } from '@open-pencil/core/layout'
import { ALL_TOOLS } from '@open-pencil/core/tools'
import type { SceneNode } from '@open-pencil/scene-graph'
import { getNodeOrThrow } from '@open-pencil/test-support/assert'

let editor: Editor

afterEach(() => editor.dispose())

function barInHugColumn() {
  editor = createEditor()
  const page = editor.graph.getPages()[0]
  const column = editor.graph.createNode('FRAME', page.id, {
    layoutMode: 'VERTICAL',
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'FIXED',
    width: 271,
    height: 1
  })
  const bar = editor.graph.createNode('RECTANGLE', column.id, {
    width: 1,
    height: 255
  })
  computeLayout(editor.graph, column.id)
  const columnHeight = () => getNodeOrThrow(editor.graph, column.id).height
  return { bar, columnHeight }
}

describe('rotation relays out the auto layout around the layer', () => {
  test('rotateNodes, its undo and its redo', () => {
    const { bar, columnHeight } = barInHugColumn()
    expect(columnHeight()).toBe(255)

    editor.rotateNodes([bar.id], 90)
    expect(columnHeight()).toBe(1)

    editor.undoAction()
    expect(columnHeight()).toBe(255)

    editor.redoAction()
    expect(columnHeight()).toBe(1)
  })

  test('undo and redo of a rotation drag', () => {
    const { bar, columnHeight } = barInHugColumn()
    editor.updateNodeWithUndo(bar.id, { rotation: 90 }, 'Rotate')
    expect(columnHeight()).toBe(1)

    editor.undoAction()
    expect(getNodeOrThrow(editor.graph, bar.id).rotation).toBe(0)
    expect(columnHeight()).toBe(255)

    editor.redoAction()
    expect(getNodeOrThrow(editor.graph, bar.id).rotation).toBe(90)
    expect(columnHeight()).toBe(1)
  })
})

function box(node: SceneNode) {
  return {
    x: node.x,
    y: node.y,
    width: node.width,
    height: node.height,
    rotation: node.rotation
  }
}

function stretchedBarsInColumn(parentId: string) {
  const column = editor.graph.createNode('FRAME', parentId, {
    layoutMode: 'VERTICAL',
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'FIXED',
    width: 100,
    height: 1
  })
  const bar = editor.graph.createNode('RECTANGLE', column.id, {
    width: 100,
    height: 20,
    layoutAlignSelf: 'STRETCH'
  })
  const other = editor.graph.createNode('RECTANGLE', column.id, {
    width: 100,
    height: 30,
    layoutAlignSelf: 'STRETCH'
  })
  return { column, bar, other }
}

function nestedStretchedBars() {
  editor = createEditor()
  const page = editor.graph.getPages()[0]
  const outer = editor.graph.createNode('FRAME', page.id, {
    layoutMode: 'VERTICAL',
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'HUG',
    width: 1,
    height: 1
  })
  const inner = stretchedBarsInColumn(outer.id)
  const sibling = editor.graph.createNode('RECTANGLE', outer.id, {
    width: 40,
    height: 40
  })
  computeLayout(editor.graph, outer.id)
  const ids = [outer.id, inner.column.id, inner.bar.id, inner.other.id, sibling.id]
  const boxes = () => ids.map((id) => box(getNodeOrThrow(editor.graph, id)))
  return { ...inner, boxes }
}

function turnedAndUndone(turn: (barId: string) => void) {
  const { bar, boxes } = nestedStretchedBars()
  const before = boxes()
  turn(bar.id)
  const turned = boxes()
  expect(getNodeOrThrow(editor.graph, bar.id).height).toBe(100)

  editor.undoAction()
  expect(boxes()).toEqual(before)

  editor.redoAction()
  expect(boxes()).toEqual(turned)
}

describe('undoing a rotation restores the size a stretching layout gave the layer', () => {
  test('rotateNodes', () => {
    turnedAndUndone((id) => editor.rotateNodes([id], 90))
  })

  test('rotateNodes turning several layers at once', () => {
    const { bar, other, boxes } = nestedStretchedBars()
    const before = boxes()

    editor.rotateNodes([bar.id, other.id], 90)
    const turned = boxes()
    expect(getNodeOrThrow(editor.graph, other.id).height).toBe(100)

    editor.undoAction()
    expect(boxes()).toEqual(before)

    editor.redoAction()
    expect(boxes()).toEqual(turned)
  })

  test('updateNodeWithUndo', () => {
    turnedAndUndone((id) => editor.updateNodeWithUndo(id, { rotation: 90 }, 'Rotate'))
  })

  test('the plugin API setter', () => {
    turnedAndUndone((id) =>
      editor.recordEdit({ label: 'Rotate' }, () => {
        const node = new FigmaAPI(editor.graph).getNodeById(id)
        if (!node) {
          throw new Error('missing layer')
        }
        node.rotation = 90
        expect(node.height).toBe(100)
      })
    )
  })

  test('the update_node tool', () => {
    const updateNode = ALL_TOOLS.find((tool) => tool.name === 'update_node')
    if (!updateNode) {
      throw new Error('update_node is missing')
    }
    turnedAndUndone((id) =>
      executeAtomicTool(editor, new FigmaAPI(editor.graph), updateNode, {
        id,
        rotation: 90
      })
    )
  })
})

describe('a turn the layout does not resize writes no size', () => {
  function looseRectangle() {
    editor = createEditor()
    const rect = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
      width: 40,
      height: 10
    })
    const written: string[] = []
    editor.onEditorEvent('node:updated', (id, changes) => {
      if (id === rect.id) {
        for (const key of Object.keys(changes)) {
          written.push(key)
        }
      }
    })
    return { id: rect.id, written }
  }

  const turns: Record<string, (id: string) => void> = {
    rotateNodes: (id) => editor.rotateNodes([id], 45),
    turnNodes: (id) => editor.turnNodes(new Map([[id, { rotation: 45 }]])),
    updateNodeWithUndo: (id) => editor.updateNodeWithUndo(id, { rotation: 45 }, 'Rotate')
  }

  test.each(Object.entries(turns))('%s', (_name, turn) => {
    const { id, written } = looseRectangle()
    turn(id)
    editor.undoAction()
    editor.redoAction()
    expect(written).not.toContain('width')
    expect(written).not.toContain('height')
    expect(getNodeOrThrow(editor.graph, id)).toMatchObject({
      width: 40,
      height: 10,
      rotation: 45
    })
  })
})

describe('undo and redo of a turn move the layers its frame pins back and forth', () => {
  function frameWithPinnedLayer(innerLayout: 'NONE' | 'VERTICAL') {
    editor = createEditor()
    const column = editor.graph.createNode('FRAME', editor.state.currentPageId, {
      layoutMode: 'VERTICAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'FIXED',
      width: 100,
      height: 1
    })
    const bar = editor.graph.createNode('FRAME', column.id, {
      width: 100,
      height: 20,
      layoutAlignSelf: 'STRETCH',
      layoutMode: innerLayout
    })
    const pinned = editor.graph.createNode('RECTANGLE', bar.id, {
      y: 15,
      width: 10,
      height: 5,
      verticalConstraint: 'MAX',
      layoutPositioning: innerLayout === 'NONE' ? 'AUTO' : 'ABSOLUTE'
    })
    computeLayout(editor.graph, column.id)
    const boxes = () => [bar.id, pinned.id].map((id) => box(getNodeOrThrow(editor.graph, id)))
    return { bar, boxes }
  }

  const turns: Record<string, (id: string) => void> = {
    rotateNodes: (id) => editor.rotateNodes([id], 90),
    turnNodes: (id) => editor.turnNodes(new Map([[id, { rotation: 90 }]])),
    updateNodeWithUndo: (id) => editor.updateNodeWithUndo(id, { rotation: 90 }, 'Rotate')
  }
  const cases = Object.entries(turns).flatMap(([name, turn]) =>
    (['NONE', 'VERTICAL'] as const).map((layout) => [name, layout, turn] as const)
  )

  test.each(cases)('%s, frame layout %s', (_name, layout, turn) => {
    const { bar, boxes } = frameWithPinnedLayer(layout)
    const before = boxes()
    turn(bar.id)
    const turned = boxes()
    expect(turned.map(({ height }) => height)).toEqual([100, 5])
    expect(turned[1].y).toBe(95)

    for (let cycle = 0; cycle < 2; cycle++) {
      editor.undoAction()
      expect(boxes()).toEqual(before)
      editor.redoAction()
      expect(boxes()).toEqual(turned)
    }
  })

  test('an edit made after the turn is undone first', () => {
    const { bar, boxes } = frameWithPinnedLayer('VERTICAL')
    const before = boxes()
    editor.rotateNodes([bar.id], 90)
    editor.updateNodeWithUndo(bar.id, { opacity: 0.5 }, 'Set opacity')

    editor.undoAction()
    editor.undoAction()
    expect(boxes()).toEqual(before)
  })
})

describe('turning a layer of a read-only library component', () => {
  test('throws before anything turns, so no layer of the batch is left turned', () => {
    editor = createEditor()
    const page = editor.state.currentPageId
    const component = editor.graph.createNode('COMPONENT', page, {
      librarySource: {
        identity: { libraryId: 'library', assetKey: 'asset', revisionId: 'revision' },
        sourceNodeId: 'source',
        readOnly: true
      }
    })
    const free = editor.graph.createNode('RECTANGLE', page, { width: 50, height: 50 })
    const locked = editor.graph.createNode('RECTANGLE', component.id, { width: 50, height: 50 })

    expect(() => editor.rotateNodes([free.id, locked.id], 90)).toThrow(
      ReadOnlyLibraryDefinitionError
    )
    expect([free.rotation, locked.rotation]).toEqual([0, 0])
    expect(editor.undo.canUndo).toBe(false)
  })
})
