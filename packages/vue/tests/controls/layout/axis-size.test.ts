import { describe, expect, test } from 'bun:test'

import { effectScope } from 'vue'

import { createEditor } from '@open-pencil/core'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { MAX_LAYOUT_LENGTH } from '@open-pencil/scene-graph/layout'
import { ownsSlotContent } from '@open-pencil/scene-graph/slots'
import { expectDefined } from '@open-pencil/test-support/assert'

import { createLayoutActions } from '#vue/controls/layout/helpers'
import { createSelectedNodeState } from '#vue/editor/selection-state/nodes'

/** Layout actions fed as the panel feeds them: copies of the selection, not graph nodes. */
function panelActions(editor: ReturnType<typeof createEditor>, id: string) {
  editor.select([id])
  const scope = effectScope()
  const actions = scope.run(() => {
    const selected = createSelectedNodeState(editor)
    return createLayoutActions({ editor, node: selected.node })
  })
  if (!actions) throw new Error('Expected layout actions')
  return { actions, scope }
}

// Figma (desktop, 2026-11-07): typing W into the panel places the layers inside by their
// constraints, as a handle drag or resize() does.
describe('a typed width or height', () => {
  test('keeps inherited dimensions and edits the dimensions of owned slot content', () => {
    const editor = createEditor()
    const { graph } = editor
    const page = editor.state.currentPageId
    const component = graph.createNode('COMPONENT', page, {
      width: 120,
      height: 100,
      componentPropertyDefinitions: [{ id: 'body', name: 'Body', type: 'SLOT', defaultValue: '' }]
    })
    graph.createNode('RECTANGLE', component.id, { width: 40, height: 20 })
    graph.createNode('FRAME', component.id, {
      componentPropertyReferences: [{ propertyId: 'body', field: 'SLOT_CONTENT' }]
    })
    const instance = graph.createInstance(component.id, page)
    if (!instance) throw new Error('Expected an instance')
    const [copy, slot] = graph.getChildren(instance.id)
    const { actions, scope } = panelActions(editor, copy.id)
    try {
      actions.updateAxisSize('width', 70)
      expect(copy.width).toBe(40)
      actions.commitAxisSize('width', 70, 40)
      expect(copy.width).toBe(40)
      expect(editor.undo.canUndo).toBe(false)

      const owned = editor.createShape('RECTANGLE', 0, 0, 40, 20, slot.id)
      editor.select([owned])
      actions.updateAxisSize('width', 70)
      actions.commitAxisSize('width', 70, 40)
      expect(graph.getNode(owned)?.width).toBe(70)
    } finally {
      scope.stop()
      editor.dispose()
    }
  })

  test('types a size into the component’s default slot content, which makes the slot the instance’s', () => {
    const editor = createEditor()
    const { graph } = editor
    const page = editor.state.currentPageId
    const icon = graph.createNode('COMPONENT', page, { width: 16, height: 16 })
    const component = graph.createNode('COMPONENT', page, {
      width: 120,
      height: 100,
      componentPropertyDefinitions: [{ id: 'body', name: 'Body', type: 'SLOT', defaultValue: '' }]
    })
    const frame = graph.createNode('FRAME', component.id, {
      width: 100,
      height: 100,
      componentPropertyReferences: [{ propertyId: 'body', field: 'SLOT_CONTENT' }]
    })
    graph.createNode('RECTANGLE', frame.id, { width: 40, height: 20 })
    const group = graph.createNode('FRAME', frame.id, { width: 40, height: 20 })
    graph.createNode('RECTANGLE', group.id, { width: 40, height: 20 })
    graph.createInstance(icon.id, frame.id)
    // A plain layer takes the size itself, a frame with layers resizes as a handle does, and a
    // nested instance in the slot is slot content like the rest. Each claims its slot.
    for (const index of [0, 1, 2]) {
      const instance = graph.createInstance(component.id, page)
      if (!instance) throw new Error('Expected an instance')
      const [slot] = graph.getChildren(instance.id)
      const layer = graph.getChildren(slot.id)[index]
      const { actions, scope } = panelActions(editor, layer.id)
      try {
        actions.updateAxisSize('width', 70)
        actions.commitAxisSize('width', 70, layer.width)
        expect(graph.getNode(layer.id)?.width).toBe(70)
        expect(ownsSlotContent(graph, expectDefined(graph.getNode(slot.id)))).toBe(true)
        expect(graph.getNode(instance.id)?.instanceOverrides.descendants.size).toBe(0)
      } finally {
        scope.stop()
      }
    }
    editor.dispose()
  })

  function setup() {
    const editor = createEditor()
    const page = editor.state.currentPageId
    const frame = editor.graph.createNode('FRAME', page, { width: 100, height: 100 })
    const stretched = editor.graph.createNode('RECTANGLE', frame.id, {
      x: 0.7,
      y: 3.75,
      width: 22.6,
      height: 16.5,
      horizontalConstraint: 'STRETCH'
    })
    const scaled = editor.graph.createNode('RECTANGLE', frame.id, {
      x: 60,
      y: 50,
      width: 20,
      height: 10,
      horizontalConstraint: 'SCALE'
    })
    const { actions, scope } = panelActions(editor, frame.id)
    const box = (node: SceneNode) => [node.x, node.y, node.width, node.height]
    return { editor, frame, stretched, scaled, actions, box, scope }
  }

  test('places the layers inside by their constraints, from where the edit began', () => {
    const { editor, frame, stretched, scaled, actions, box, scope } = setup()
    try {
      // Scrubbing passes through other widths; each step places from the start, not the last step.
      actions.updateAxisSize('width', 300)
      actions.updateAxisSize('width', 120.4)
      expect(box(frame)).toEqual([0, 0, 120.4, 100])
      expect(box(stretched)).toEqual([0.7, 3.75, 42.6, 16.5])
      expect(scaled.x).toBeCloseTo(72.24, 6)
      expect(scaled.width).toBeCloseTo(24.08, 6)
      actions.commitAxisSize('width', 120.4, 100)

      editor.undoAction()
      expect([box(frame), box(stretched), box(scaled)]).toEqual([
        [0, 0, 100, 100],
        [0.7, 3.75, 22.6, 16.5],
        [60, 50, 20, 10]
      ])
      expect(editor.undo.canUndo).toBe(false)
    } finally {
      scope.stop()
      editor.dispose()
    }
  })

  test('cancelling puts the layers inside back', () => {
    const { editor, frame, stretched, actions, box, scope } = setup()
    try {
      actions.updateAxisSize('width', 70)
      expect(stretched.x).toBeCloseTo(-6.7, 6)
      expect(stretched.width).toBeCloseTo(7.4, 6)
      expect(stretched.flipX).toBe(true)
      actions.cancelPreview()
      expect([box(frame), box(stretched), stretched.flipX]).toEqual([
        [0, 0, 100, 100],
        [0.7, 3.75, 22.6, 16.5],
        false
      ])
      expect(editor.undo.canUndo).toBe(false)
    } finally {
      scope.stop()
      editor.dispose()
    }
  })

  test('a selection change puts an unfinished size back, as other previews do', () => {
    const { editor, frame, stretched, actions, box, scope } = setup()
    try {
      actions.updateAxisSize('width', 150)
      expect(stretched.width).toBe(72.6)
      editor.select([stretched.id])
      expect([box(frame), box(stretched)]).toEqual([
        [0, 0, 100, 100],
        [0.7, 3.75, 22.6, 16.5]
      ])
      // The rest of that scrub reaches the newly selected layer, and leaves it be.
      actions.updateAxisSize('width', 160)
      expect(box(stretched)).toEqual([0.7, 3.75, 22.6, 16.5])
      actions.commitAxisSize('width', 160, 100)
      expect(box(stretched)).toEqual([0.7, 3.75, 22.6, 16.5])
      expect(frame.width).toBe(100)
      expect(editor.undo.canUndo).toBe(false)
    } finally {
      scope.stop()
      editor.dispose()
    }
  })

  test('a document loaded mid-edit is left as it loaded', () => {
    const { editor, frame, stretched, actions, scope } = setup()
    try {
      actions.updateAxisSize('width', 150)
      // The same ids in the new document, as reopening a saved copy gives.
      const copy = new SceneGraph()
      for (const node of editor.graph.getAllNodes()) copy.nodes.set(node.id, structuredClone(node))
      const loadedFrame = copy.getNode(frame.id)
      if (!loadedFrame) throw new Error('Expected the frame in the copy')
      editor.replaceGraph(copy)
      expect(loadedFrame.width).toBe(150)
      // The panel still holds the old frame and sends it once more before it lets go.
      const loadedChild = copy.getNode(stretched.id)
      actions.updateAxisSize('width', 90)
      expect([loadedFrame.width, loadedChild?.width]).toEqual([150, 72.6])
      actions.cancelPreview()
      actions.commitAxisSize('width', 90, 100)
      expect([loadedFrame.width, loadedChild?.width]).toEqual([150, 72.6])
      expect(editor.undo.canUndo).toBe(false)
    } finally {
      scope.stop()
      editor.dispose()
    }
  })

  test('a read-only library layer refuses the size before anything moves', () => {
    const editor = createEditor()
    let scope: ReturnType<typeof effectScope> | undefined
    try {
      const page = editor.state.currentPageId
      const remote = editor.graph.createNode('COMPONENT', page, {
        width: 100,
        height: 50,
        librarySource: {
          identity: { libraryId: 'design-system', assetKey: 'card', revisionId: 'r1' },
          sourceNodeId: 'source',
          readOnly: true
        }
      })
      const inner = editor.graph.createNode('RECTANGLE', remote.id, {
        x: 10,
        width: 20,
        height: 10,
        horizontalConstraint: 'STRETCH'
      })
      const panel = panelActions(editor, remote.id)
      scope = panel.scope
      panel.actions.updateAxisSize('width', 150)
      panel.actions.updateAxisSize('width', 160)
      expect([remote.width, inner.width]).toEqual([100, 20])
      panel.actions.commitAxisSize('width', 160, 100)
      expect([remote.width, inner.width]).toEqual([100, 20])
      expect(editor.undo.canUndo).toBe(false)
    } finally {
      scope?.stop()
      editor.dispose()
    }
  })

  test('an instance turns its Left & right layer over past zero, as in Figma', () => {
    const editor = createEditor()
    let scope: ReturnType<typeof effectScope> | undefined
    try {
      const page = editor.state.currentPageId
      const card = editor.graph.createNode('COMPONENT', page, { width: 100, height: 50 })
      editor.graph.createNode('RECTANGLE', card.id, {
        x: 10,
        y: 30,
        width: 20,
        height: 10,
        horizontalConstraint: 'STRETCH'
      })
      const instance = editor.graph.createInstance(card.id, page)
      if (!instance) throw new Error('Expected an instance')
      const panel = panelActions(editor, instance.id)
      scope = panel.scope
      panel.actions.updateAxisSize('width', 70)
      panel.actions.commitAxisSize('width', 70, 100)
      const bar = editor.graph.getChildren(instance.id)[0]
      expect(bar).toMatchObject({ x: 0, width: 10, flipX: true })
    } finally {
      scope?.stop()
      editor.dispose()
    }
  })
})

// A handle drag scales a vector's path with its box; the fields resize it the same way.
describe('a typed width or height on a vector', () => {
  const triangle = {
    vertices: [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 }
    ],
    segments: [0, 1, 2].map((start) => ({
      start,
      end: (start + 1) % 3,
      tangentStart: { x: 0, y: 0 },
      tangentEnd: { x: 0, y: 0 }
    })),
    regions: []
  }
  const pathOf = (node: SceneNode) => node.vectorNetwork?.vertices.map(({ x, y }) => [x, y])

  /** A 100 × 100 triangle in `parent`, or in a new component whose instance the test edits. */
  function triangleIn(editor: ReturnType<typeof createEditor>, parent: string) {
    return editor.graph.createNode('VECTOR', parent, {
      width: 100,
      height: 100,
      vectorNetwork: structuredClone(triangle)
    })
  }

  test('scales its path from where the edit began, and undo puts it back', () => {
    const editor = createEditor()
    const vector = triangleIn(editor, editor.state.currentPageId)
    const { actions, scope } = panelActions(editor, vector.id)
    try {
      actions.updateAxisSize('height', 300)
      actions.updateAxisSize('height', 150)
      actions.commitAxisSize('height', 150, 100)
      expect([vector.width, vector.height]).toEqual([100, 150])
      expect(pathOf(vector)).toEqual([
        [0, 0],
        [100, 0],
        [100, 150]
      ])
      editor.undo.undo()
      expect(vector.height).toBe(100)
      expect(pathOf(vector)).toEqual([
        [0, 0],
        [100, 0],
        [100, 100]
      ])
    } finally {
      scope.stop()
      editor.dispose()
    }
  })

  test('scales the path of a vector an instance’s slot owns', () => {
    const editor = createEditor()
    let scope: ReturnType<typeof effectScope> | undefined
    try {
      const page = editor.state.currentPageId
      const card = editor.graph.createNode('COMPONENT', page, {
        width: 100,
        height: 100,
        componentPropertyDefinitions: [{ id: 'body', name: 'Body', type: 'SLOT', defaultValue: '' }]
      })
      editor.graph.createNode('FRAME', card.id, {
        width: 100,
        height: 100,
        componentPropertyReferences: [{ propertyId: 'body', field: 'SLOT_CONTENT' }]
      })
      const instance = editor.graph.createInstance(card.id, page)
      const slot = instance && editor.graph.getChildren(instance.id)[0]
      if (!slot) throw new Error('Expected the instance to copy the slot')
      // Adding a layer makes the slot's content the instance's own.
      editor.createShape('RECTANGLE', 0, 0, 10, 10, slot.id)
      const copy = triangleIn(editor, slot.id)
      const panel = panelActions(editor, copy.id)
      scope = panel.scope
      panel.actions.updateAxisSize('width', 40)
      panel.actions.commitAxisSize('width', 40, 100)
      expect(copy.width).toBe(40)
      expect(pathOf(copy)).toEqual([
        [0, 0],
        [40, 0],
        [40, 100]
      ])
    } finally {
      scope?.stop()
      editor.dispose()
    }
  })

  test('a text layer with saved outlines stops filling, so layout keeps the typed width', () => {
    const editor = createEditor()
    const page = editor.state.currentPageId
    const row = editor.graph.createNode('FRAME', page, {
      width: 300,
      height: 50,
      layoutMode: 'HORIZONTAL'
    })
    const label = editor.graph.createNode('TEXT', row.id, {
      width: 300,
      height: 20,
      text: 'Label',
      layoutGrow: 1,
      fillGeometry: [{ windingRule: 'NONZERO', commandsBlob: new Uint8Array([1, 0, 0, 0, 0]) }]
    })
    const { actions, scope } = panelActions(editor, label.id)
    try {
      actions.updateAxisSize('width', 120)
      actions.commitAxisSize('width', 120, 300)
      editor.runLayoutForNode(row.id)
      expect(label.layoutGrow).toBe(0)
      expect(label.width).toBe(120)
    } finally {
      scope.stop()
      editor.dispose()
    }
  })
})

describe('a typed share', () => {
  test('places the layers inside by their constraints, and cancels with them', () => {
    const editor = createEditor()
    const page = editor.state.currentPageId
    const parent = editor.graph.createNode('FRAME', page, { width: 400, height: 200 })
    const frame = editor.graph.createNode('FRAME', parent.id, {
      width: 200,
      height: 100,
      relativeWidth: { percent: 50, basis: 'PARENT' }
    })
    const pinned = editor.graph.createNode('RECTANGLE', frame.id, {
      x: 180,
      width: 20,
      height: 10,
      horizontalConstraint: 'MAX'
    })
    const { actions, scope } = panelActions(editor, frame.id)
    try {
      actions.updateRelativePercent('width', 90)
      actions.updateRelativePercent('width', 75)
      expect(editor.graph.getNode(frame.id)?.width).toBe(300)
      expect(editor.graph.getNode(pinned.id)?.x).toBe(280)
      actions.cancelPreview()
      expect(editor.graph.getNode(frame.id)?.width).toBe(200)
      expect(editor.graph.getNode(pinned.id)?.x).toBe(180)
      actions.updateRelativePercent('width', 75)
      actions.commitAxisSize('width', 75, 50)
      editor.undo.undo()
      expect(editor.graph.getNode(pinned.id)?.x).toBe(180)
      expect(editor.graph.getNode(frame.id)?.relativeWidth?.percent).toBe(50)
    } finally {
      scope.stop()
      editor.dispose()
    }
  })

  test('a locked layer keeps its ratio', () => {
    const editor = createEditor()
    const parent = editor.graph.createNode('FRAME', editor.state.currentPageId, {
      width: 200,
      height: 200
    })
    const locked = editor.graph.createNode('RECTANGLE', parent.id, {
      width: 100,
      height: 50,
      targetAspectRatio: { x: 2, y: 1 },
      relativeWidth: { percent: 50, basis: 'PARENT' }
    })
    const { actions, scope } = panelActions(editor, locked.id)
    try {
      actions.updateRelativePercent('width', 75)
      actions.commitAxisSize('width', 75, 50)
      expect(editor.graph.getNode(locked.id)).toMatchObject({ width: 150, height: 75 })
    } finally {
      scope.stop()
      editor.dispose()
    }
  })

  test('a locked layer with a share on its other side keeps that share, within bounds', () => {
    const editor = createEditor()
    const parent = editor.graph.createNode('FRAME', editor.state.currentPageId, {
      width: 200,
      height: 100
    })
    const both = editor.graph.createNode('RECTANGLE', parent.id, {
      width: 100,
      height: 50,
      targetAspectRatio: { x: 2, y: 1 },
      relativeWidth: { percent: 50, basis: 'PARENT' },
      relativeHeight: { percent: 50, basis: 'PARENT' }
    })
    const big = editor.graph.createNode('FRAME', editor.state.currentPageId, {
      width: 20_000,
      height: 100
    })
    const thin = editor.graph.createNode('RECTANGLE', big.id, {
      width: 100,
      height: 12_800,
      targetAspectRatio: { x: 1, y: 128 },
      relativeWidth: { percent: 0.5, basis: 'PARENT' }
    })
    try {
      const first = panelActions(editor, both.id)
      try {
        first.actions.updateRelativePercent('width', 75)
        first.actions.commitAxisSize('width', 75, 50)
        expect(editor.graph.getNode(both.id)).toMatchObject({ width: 150, height: 50 })
      } finally {
        first.scope.stop()
      }
      const second = panelActions(editor, thin.id)
      try {
        second.actions.updateRelativePercent('width', 10_000)
        second.actions.commitAxisSize('width', 10_000, 0.5)
        expect(editor.graph.getNode(thin.id)?.height).toBe(MAX_LAYOUT_LENGTH)
      } finally {
        second.scope.stop()
      }
    } finally {
      editor.dispose()
    }
  })

  test("scales a vector's path with it, and takes the path back on cancel and undo", () => {
    const editor = createEditor()
    const parent = editor.graph.createNode('FRAME', editor.state.currentPageId, {
      width: 200,
      height: 100
    })
    const vector = editor.graph.createNode('VECTOR', parent.id, {
      width: 100,
      height: 50,
      relativeWidth: { percent: 50, basis: 'PARENT' },
      vectorNetwork: {
        vertices: [
          { x: 0, y: 0 },
          { x: 100, y: 50 }
        ],
        segments: [{ start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }],
        regions: []
      }
    })
    const end = () => editor.graph.getNode(vector.id)?.vectorNetwork?.vertices[1]
    const { actions, scope } = panelActions(editor, vector.id)
    try {
      actions.updateRelativePercent('width', 90)
      actions.updateRelativePercent('width', 75)
      expect(end()).toMatchObject({ x: 150, y: 50 })
      actions.updateRelativePercent('width', 50)
      expect(end()).toMatchObject({ x: 100, y: 50 })
      actions.updateRelativePercent('width', 75)
      actions.cancelPreview()
      expect(end()).toMatchObject({ x: 100, y: 50 })
      actions.updateRelativePercent('width', 75)
      actions.commitAxisSize('width', 75, 50)
      expect(end()).toMatchObject({ x: 150, y: 50 })
      editor.undo.undo()
      expect(end()).toMatchObject({ x: 100, y: 50 })
    } finally {
      scope.stop()
      editor.dispose()
    }
  })
})
