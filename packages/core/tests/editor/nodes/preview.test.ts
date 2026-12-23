import { describe, expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { hasInstanceOverride } from '@open-pencil/scene-graph/instances'

function layerNamed(graph: SceneGraph, name: string) {
  const found = [...graph.getAllNodes()].find((node) => node.name === name)
  if (!found) throw new Error(`Missing ${name}`)
  return found
}

async function openRectangles() {
  await initCodec()
  const source = new SceneGraph()
  const page = source.getPages()[0]
  for (const name of ['Moved', 'Other']) {
    source.createNode('RECTANGLE', page.id, { name, x: 10, y: 10, width: 40, height: 40 })
  }
  const bytes = await exportFigFile(source)
  const graph = await parseFigFile(bytes.slice().buffer, { populate: 'first-page' })
  return {
    graph,
    editor: createEditor({ graph }),
    layer: (name: string) => layerNamed(graph, name)
  }
}

async function saveAndReopen(graph: SceneGraph) {
  return parseFigFile((await exportFigFile(graph)).slice().buffer)
}

describe('owned node previews', () => {
  test.each(['cancel', 'commit', 'no-op'] as const)(
    '%s restoration preserves an outside marker on an uncaptured field',
    (terminal) => {
      const editor = createEditor()
      try {
        const node = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
          x: 10,
          opacity: 1
        })
        const preview = editor.beginNodePreview('Move')
        preview.update(node.id, { x: 40 })
        if (terminal === 'no-op') preview.update(node.id, { x: 10 })
        editor.graph.updateNode(node.id, { opacity: 0.35 })

        if (terminal === 'cancel') preview.cancel()
        else preview.commit()

        expect(node.opacity).toBe(0.35)
        expect(node.source.editedFields).toContain('opacity')
        if (terminal === 'commit') expect(node.source.editedFields).toContain('x')
        else expect(node.source.editedFields).not.toContain('x')
      } finally {
        editor.dispose()
      }
    }
  )

  test.each(['cancel', 'commit', 'no-op'] as const)(
    '%s restoration preserves an outside marker on a captured field changed externally',
    (terminal) => {
      const editor = createEditor()
      try {
        const node = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, { x: 10 })
        const preview = editor.beginNodePreview('Move')
        preview.update(node.id, { x: 40 })
        if (terminal === 'no-op') preview.update(node.id, { x: 10 })
        editor.graph.updateNode(node.id, { x: 70 })

        if (terminal === 'cancel') preview.cancel()
        else preview.commit()

        expect(node.x).toBe(70)
        expect(node.source.editedFields).toContain('x')
        expect(editor.undo.canUndo).toBe(false)
      } finally {
        editor.dispose()
      }
    }
  )

  test.each(['cancel', 'commit', 'no-op'] as const)(
    '%s restoration preserves an outside marker when the external value equals the preview',
    (terminal) => {
      const editor = createEditor()
      try {
        const node = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, { x: 10 })
        const preview = editor.beginNodePreview('Move')
        preview.update(node.id, { x: 40 })
        if (terminal === 'no-op') {
          preview.update(node.id, { x: 10 })
          editor.graph.updateNode(node.id, { x: 10 })
        } else {
          editor.graph.updateNode(node.id, { x: 40 })
        }

        if (terminal === 'cancel') preview.cancel()
        else preview.commit()

        expect(node.source.editedFields).toContain('x')
      } finally {
        editor.dispose()
      }
    }
  )

  test('cancel restores only preview-owned fields inside a replaced paint list', () => {
    const editor = createEditor()
    try {
      const original = {
        type: 'IMAGE' as const,
        color: { r: 0, g: 0, b: 0, a: 1 },
        opacity: 1,
        visible: true,
        imageHash: 'original',
        imageScaleMode: 'CROP' as const,
        imageTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
      }
      const node = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
        fills: [original]
      })
      const preview = editor.beginNodePreview('Crop image')
      preview.update(node.id, {
        fills: [
          {
            ...original,
            imageTransform: { ...original.imageTransform, m02: 0.25 }
          }
        ]
      })
      editor.graph.updateNode(node.id, {
        fills: [
          {
            ...original,
            imageHash: 'replacement',
            opacity: 0.4,
            imageTransform: { ...original.imageTransform, m02: 0.25 }
          }
        ]
      })

      preview.cancel()

      expect(node.fills[0]).toEqual({
        ...original,
        imageHash: 'replacement',
        opacity: 0.4
      })
    } finally {
      editor.dispose()
    }
  })

  test('cancel restores a preview-owned paint leaf after an outside append', () => {
    const editor = createEditor()
    try {
      const target = {
        type: 'IMAGE' as const,
        color: { r: 0, g: 0, b: 0, a: 1 },
        opacity: 1,
        visible: true,
        imageHash: 'target',
        imageScaleMode: 'CROP' as const,
        imageTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
      }
      const appended = {
        type: 'SOLID' as const,
        color: { r: 1, g: 0, b: 0, a: 1 },
        opacity: 0.75,
        visible: true
      }
      const node = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
        fills: [target]
      })
      const preview = editor.beginNodePreview('Crop image')
      preview.update(node.id, {
        fills: [{ ...target, imageTransform: { ...target.imageTransform, m02: 0.25 } }]
      })
      editor.graph.updateNode(node.id, {
        fills: [
          {
            ...target,
            imageTransform: { ...target.imageTransform, m02: 0.25 }
          },
          appended
        ]
      })

      preview.cancel()

      expect(node.fills).toEqual([target, appended])
    } finally {
      editor.dispose()
    }
  })

  test('cancel follows a preview-owned paint through an outside reorder', () => {
    const editor = createEditor()
    try {
      const target = {
        type: 'IMAGE' as const,
        color: { r: 0, g: 0, b: 0, a: 1 },
        opacity: 1,
        visible: true,
        imageHash: 'target',
        imageScaleMode: 'CROP' as const,
        imageTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
      }
      const other = {
        type: 'SOLID' as const,
        color: { r: 1, g: 0, b: 0, a: 1 },
        opacity: 0.75,
        visible: true
      }
      const node = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
        fills: [target, other]
      })
      const preview = editor.beginNodePreview('Crop image')
      preview.update(node.id, {
        fills: [{ ...target, imageTransform: { ...target.imageTransform, m02: 0.25 } }, other]
      })
      editor.graph.updateNode(node.id, {
        fills: [
          other,
          {
            ...target,
            imageHash: 'replacement',
            opacity: 0.4,
            imageTransform: { ...target.imageTransform, m02: 0.25 }
          }
        ]
      })

      preview.cancel()

      expect(node.fills).toEqual([other, { ...target, imageHash: 'replacement', opacity: 0.4 }])
    } finally {
      editor.dispose()
    }
  })

  test('cancel preserves removal of the preview-owned paint', () => {
    const editor = createEditor()
    try {
      const target = {
        type: 'IMAGE' as const,
        color: { r: 0, g: 0, b: 0, a: 1 },
        opacity: 1,
        visible: true,
        imageHash: 'target',
        imageScaleMode: 'CROP' as const,
        imageTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
      }
      const other = {
        type: 'SOLID' as const,
        color: { r: 1, g: 0, b: 0, a: 1 },
        opacity: 0.75,
        visible: true
      }
      const node = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
        fills: [target, other]
      })
      const preview = editor.beginNodePreview('Crop image')
      preview.update(node.id, {
        fills: [{ ...target, imageTransform: { ...target.imageTransform, m02: 0.25 } }, other]
      })
      editor.graph.updateNode(node.id, { fills: [other] })

      preview.cancel()

      expect(node.fills).toEqual([other])
    } finally {
      editor.dispose()
    }
  })

  test('undo and redo drop an open preview, which then records nothing', () => {
    const editor = createEditor()
    try {
      const { id } = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
        width: 100
      })
      const width = () => editor.graph.getNode(id)?.width
      editor.updateNodeWithUndo(id, { width: 200 }, 'Resize')

      const undone = editor.beginNodePreview('Resize')
      undone.update(id, { width: 300 })
      editor.undoAction()
      undone.update(id, { width: 310 })
      undone.commit()
      expect(width()).toBe(100)

      const redone = editor.beginNodePreview('Resize')
      redone.update(id, { width: 300 })
      editor.redoAction()
      redone.commit()
      expect(width()).toBe(200)
      expect(editor.undo.canRedo).toBe(false)
      editor.undoAction()
      expect(width()).toBe(100)
      expect(editor.undo.canUndo).toBe(false)
    } finally {
      editor.dispose()
    }
  })

  test('publishes layout children with their layout provenance and preserves one-step undo', () => {
    const editor = createEditor()
    try {
      const parent = editor.graph.createNode('FRAME', editor.state.currentPageId, {
        width: 200,
        height: 100,
        layoutMode: 'HORIZONTAL',
        primaryAxisSizing: 'FIXED',
        counterAxisSizing: 'FIXED'
      })
      const child = editor.graph.createNode('RECTANGLE', parent.id, { layoutGrow: 1, height: 20 })
      editor.runLayoutForNode(parent.id)
      const updates: Array<{ id: string; changes: Partial<SceneNode>; layout: boolean }> = []
      editor.onEditorEvent('node:updated', (id, changes) => {
        updates.push({ id, changes, layout: editor.graph.isApplyingLayout })
      })
      const preview = editor.beginNodePreview('Resize')
      expect(editor.isInteractiveEditing()).toBe(false)
      preview.update(parent.id, { width: 320 })
      preview.update(parent.id, { width: 340 })
      expect(updates).toEqual([])
      expect(editor.isInteractiveEditing()).toBe(true)
      preview.commit()
      expect(editor.isInteractiveEditing()).toBe(false)
      expect(updates.find((update) => update.id === child.id)).toMatchObject({
        changes: { width: 340 },
        layout: true
      })
      expect(updates.filter((update) => update.id === child.id)).toHaveLength(1)
      editor.undoAction()
      expect([parent.width, child.width]).toEqual([200, 200])
      expect(editor.undo.canUndo).toBe(false)
      editor.redoAction()
      expect([parent.width, child.width]).toEqual([340, 340])
    } finally {
      editor.dispose()
    }
  })

  test('captures implicit style detachment and text-cache invalidation for commit, undo and cancel', () => {
    const editor = createEditor()
    try {
      const node = editor.graph.createNode('TEXT', editor.state.currentPageId, {
        text: 'Preview',
        fontSize: 16,
        textStyleId: 'linked-style',
        derivedTextGlyphs: [],
        textPicture: new Uint8Array([1, 2, 3])
      })
      const updates: Partial<SceneNode>[] = []
      editor.onEditorEvent('node:updated', (id, changes) => {
        if (id === node.id) updates.push(changes)
      })
      const preview = editor.beginNodePreview('Font size')
      preview.update(node.id, { fontSize: 32 })
      expect(updates).toEqual([])
      expect(node.textStyleId).toBeNull()
      preview.commit()
      expect(updates[0]).toMatchObject({
        fontSize: 32,
        textStyleId: null,
        derivedTextGlyphs: null,
        textPicture: null
      })
      editor.undoAction()
      expect(node.fontSize).toBe(16)
      expect(node.textStyleId).toBe('linked-style')
      expect(node.derivedTextGlyphs).toEqual([])
      expect(node.textPicture).toEqual(new Uint8Array([1, 2, 3]))
      const count = updates.length
      const cancelled = editor.beginNodePreview()
      cancelled.update(node.id, { fontSize: 48 })
      cancelled.cancel()
      expect(updates).toHaveLength(count)
      expect(node.fontSize).toBe(16)
      expect(node.textStyleId).toBe('linked-style')
      expect(node.derivedTextGlyphs).toEqual([])
    } finally {
      editor.dispose()
    }
  })

  for (const terminal of ['selection', 'replacement', 'disposal'] as const) {
    test(`${terminal} cancels the old edit and ignores its trailing input`, () => {
      const editor = createEditor()
      try {
        const node = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, { x: 10 })
        const preview = editor.beginNodePreview()
        preview.update(node.id, { x: 50 })
        if (terminal === 'selection') editor.select([node.id])
        if (terminal === 'replacement') editor.replaceGraph(new SceneGraph())
        if (terminal === 'disposal') editor.dispose()
        expect(preview.closed).toBe(true)
        expect(node.x).toBe(10)
        preview.update(node.id, { x: 90 })
        preview.commit()
        expect(node.x).toBe(10)
        expect(editor.undo.canUndo).toBe(false)
        expect(editor.isInteractiveEditing()).toBe(false)
      } finally {
        editor.dispose()
      }
    })
  }

  test('deleting an unchanged target cancels the other targets without resurrecting it', () => {
    const editor = createEditor()
    try {
      const first = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, { x: 10 })
      const second = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, { x: 20 })
      const preview = editor.beginNodePreview()
      preview.update(first.id, { x: 10 })
      preview.update(second.id, { x: 30 })
      editor.graph.deleteNode(first.id)
      expect(preview.closed).toBe(true)
      expect(editor.graph.getNode(first.id)).toBeUndefined()
      expect(second.x).toBe(20)
      expect(editor.isInteractiveEditing()).toBe(false)
    } finally {
      editor.dispose()
    }
  })

  test('preview observers unwind after exceptions and include nested layout updates', () => {
    const graph = new SceneGraph()
    const node = graph.createNode('RECTANGLE', graph.getPages()[0].id, { x: 10 })
    const previous: number[] = []
    expect(() =>
      graph.runPreviewUpdates(
        () => {
          graph.runPreviewUpdates(() => graph.updateNode(node.id, { x: 20 }))
          throw new Error('Interrupted preview')
        },
        (before) => {
          previous.push(before.x)
        }
      )
    ).toThrow('Interrupted preview')
    graph.runPreviewUpdates(() => graph.updateNode(node.id, { x: 30 }))
    expect(previous).toEqual([10])
  })

  test('history batches are not live interactions and interaction release is idempotent', () => {
    const editor = createEditor()
    try {
      editor.undo.beginBatch('Programmatic work')
      expect(editor.isInteractiveEditing()).toBe(false)
      const endFirst = editor.beginInteractiveEdit()
      const endSecond = editor.beginInteractiveEdit()
      endFirst()
      endFirst()
      expect(editor.isInteractiveEditing()).toBe(true)
      endSecond()
      expect(editor.isInteractiveEditing()).toBe(false)
      editor.undo.commitBatch()
    } finally {
      editor.dispose()
    }
  })

  test('rejects library-definition previews without leaving an active edit', () => {
    const editor = createEditor()
    try {
      const node = editor.graph.createNode('COMPONENT', editor.state.currentPageId, {
        x: 10,
        librarySource: {
          identity: { libraryId: 'design-system', assetKey: 'button', revisionId: 'r1' },
          sourceNodeId: 'source',
          readOnly: true
        }
      })
      const preview = editor.beginNodePreview()
      expect(() => preview.update(node.id, { x: 30 })).toThrow('Edit the source library')
      expect(preview.closed).toBe(true)
      expect(node.x).toBe(10)
      expect(editor.isInteractiveEditing()).toBe(false)
    } finally {
      editor.dispose()
    }
  })

  test('unchanged terminal commits do not add history for non-preview controls', () => {
    const editor = createEditor()
    try {
      const node = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, { opacity: 1 })
      editor.commitNodeUpdate(node.id, { opacity: 1 })
      expect(editor.undo.canUndo).toBe(false)
    } finally {
      editor.dispose()
    }
  })

  test('a cancelled preview on an instance layer leaves no override behind', () => {
    const editor = createEditor()
    try {
      const graph = editor.graph
      const page = graph.getPages()[0]
      const main = graph.createNode('COMPONENT', page.id, { width: 100, height: 100 })
      graph.createNode('RECTANGLE', main.id, { width: 50, height: 50 })
      const instance = graph.createInstance(main.id, page.id)
      if (!instance) throw new Error('instance not created')
      const layerId = instance.childIds[0]

      const preview = editor.beginNodePreview('Opacity')
      preview.update(layerId, { opacity: 0.5 })
      expect(hasInstanceOverride(graph, layerId, 'opacity')).toBe(true)
      preview.cancel()

      expect(graph.getNode(layerId)?.opacity).toBe(1)
      expect(hasInstanceOverride(graph, layerId, 'opacity')).toBe(false)
    } finally {
      editor.dispose()
    }
  })

  test('returning to the original value closes without an undo entry', () => {
    const editor = createEditor()
    try {
      const node = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, { x: 10 })
      const preview = editor.beginNodePreview()
      preview.update(node.id, { x: 40 })
      preview.update(node.id, { x: 10 })
      preview.commit()
      expect(preview.closed).toBe(true)
      expect(editor.undo.canUndo).toBe(false)
      expect(editor.isInteractiveEditing()).toBe(false)
    } finally {
      editor.dispose()
    }
  })

  test('an edit committed from a preview reaches the saved copy of an opened .fig', async () => {
    const { graph, editor, layer } = await openRectangles()
    try {
      const preview = editor.beginNodePreview('Move')
      preview.update(layer('Moved').id, { x: 300 })
      preview.commit()
      expect(layerNamed(await saveAndReopen(graph), 'Moved').x).toBe(300)
    } finally {
      editor.dispose()
    }
  })

  test('an edit committed from a preview is saved next to an edit of another layer', async () => {
    const { graph, editor, layer } = await openRectangles()
    try {
      const preview = editor.beginNodePreview('Move')
      preview.update(layer('Moved').id, { x: 300 })
      preview.commit()
      editor.updateNodeWithUndo(layer('Other').id, { name: 'Renamed' }, 'Rename')
      const saved = await saveAndReopen(graph)
      expect(layerNamed(saved, 'Moved').x).toBe(300)
      expect(layerNamed(saved, 'Renamed').x).toBe(10)
    } finally {
      editor.dispose()
    }
  })

  test('a cancelled preview leaves the saved position of an opened .fig as it was', async () => {
    const { graph, editor, layer } = await openRectangles()
    try {
      const preview = editor.beginNodePreview('Move')
      preview.update(layer('Moved').id, { x: 300 })
      preview.cancel()
      editor.updateNodeWithUndo(layer('Moved').id, { name: 'Renamed' }, 'Rename')
      expect(layerNamed(await saveAndReopen(graph), 'Renamed').x).toBe(10)
    } finally {
      editor.dispose()
    }
  })
})
