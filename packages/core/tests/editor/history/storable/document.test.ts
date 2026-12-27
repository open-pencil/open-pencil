import { afterEach, describe, test } from 'bun:test'

import { createEditorWithRenderer, disposeFlattenEditors } from '#core-tests/helpers/flatten'
import { expectStorableEdit } from '#core-tests/helpers/history/storable'

import { STATUS_WORKFLOW_PRESETS, writeStatusWorkflow } from '@open-pencil/scene-graph/statuses'
import { expectDefined } from '@open-pencil/test-support/assert'

import { createEditor, type Editor } from '#core/editor'

const opened: Editor[] = []

afterEach(() => {
  for (const editor of opened.splice(0)) editor.dispose()
  disposeFlattenEditors()
})

const RED = { r: 1, g: 0, b: 0, a: 1 }

/**
 * An editor with two rectangles on its page, the second with a stroke, a colour variable in a
 * collection, and an empty history.
 */
function setup(editor: Editor = createEditor()) {
  opened.push(editor)
  const { graph } = editor
  const pageId = editor.state.currentPageId
  const paint = { type: 'SOLID' as const, color: RED, opacity: 1, visible: true }
  const first = graph.createNode('RECTANGLE', pageId, { x: 0, y: 0, width: 50, height: 50 })
  const second = graph.createNode('RECTANGLE', pageId, {
    x: 30,
    y: 30,
    width: 50,
    height: 50,
    fills: [paint],
    strokes: [{ type: 'SOLID', color: RED, weight: 4, opacity: 1, visible: true, align: 'CENTER' }]
  })
  const collection = graph.createCollection('Colors')
  const brand = graph.createVariable('Brand', 'COLOR', collection.id, RED)
  editor.undo.clear()
  return { editor, graph, pageId, first, second, collection, brand }
}

describe('steps of structure edits are data', () => {
  test('group and ungroup', async () => {
    const { editor, first, second } = setup()
    editor.select([first.id, second.id])
    await expectStorableEdit(editor, () => editor.groupSelected())
    editor.select([first.id, second.id])
    editor.groupSelected()
    editor.undo.clear()
    await expectStorableEdit(editor, () => editor.ungroupSelected())
  })

  test('a boolean operation, a flatten, and an outline', async () => {
    const boolean = setup()
    boolean.editor.select([boolean.first.id, boolean.second.id])
    await expectStorableEdit(boolean.editor, () => boolean.editor.booleanOperationSelected('UNION'))
    // Flattening and outlining draw the shapes' outlines with CanvasKit.
    const flatten = setup((await createEditorWithRenderer()).editor)
    flatten.editor.select([flatten.first.id, flatten.second.id])
    await expectStorableEdit(flatten.editor, () => flatten.editor.flattenSelected())
    const outline = setup((await createEditorWithRenderer()).editor)
    outline.editor.select([outline.second.id])
    await expectStorableEdit(outline.editor, () => outline.editor.outlineStrokeSelected())
  })

  test('auto layout around a selection, and a frame around it', async () => {
    const layout = setup()
    layout.editor.select([layout.first.id, layout.second.id])
    await expectStorableEdit(layout.editor, () => layout.editor.wrapInAutoLayout())
    const frame = setup()
    frame.editor.select([frame.first.id, frame.second.id])
    await expectStorableEdit(frame.editor, () => frame.editor.frameSelection())
  })

  test('stacking order, visibility, lock, and a rename', async () => {
    const order = setup()
    order.editor.select([order.first.id])
    await expectStorableEdit(order.editor, () => order.editor.bringToFront())
    const shown = setup()
    shown.editor.select([shown.first.id])
    await expectStorableEdit(shown.editor, () => shown.editor.toggleVisibility())
    const locked = setup()
    locked.editor.select([locked.first.id])
    await expectStorableEdit(locked.editor, () => locked.editor.toggleLock())
    const renamed = setup()
    await expectStorableEdit(renamed.editor, () => renamed.editor.renameNode(renamed.first.id, 'A'))
  })

  test('a flip, an opacity, and a property edit', async () => {
    const flip = setup()
    await expectStorableEdit(flip.editor, () =>
      flip.editor.flipNodes([flip.first.id], 'horizontal')
    )
    const faded = setup()
    faded.editor.select([faded.first.id])
    await expectStorableEdit(faded.editor, () => faded.editor.setOpacity(0.5))
    const rounded = setup()
    await expectStorableEdit(rounded.editor, () =>
      rounded.editor.updateNodeWithUndo(rounded.first.id, { cornerRadius: 8 }, 'Radius')
    )
  })

  test('a shape drawn, a duplicate, and a delete', async () => {
    const drawn = setup()
    await expectStorableEdit(drawn.editor, () =>
      drawn.editor.createShape('ELLIPSE', 200, 200, 40, 40)
    )
    const copied = setup()
    copied.editor.select([copied.first.id])
    await expectStorableEdit(copied.editor, () => copied.editor.duplicateSelected())
    const deleted = setup()
    deleted.editor.select([deleted.first.id, deleted.second.id])
    await expectStorableEdit(deleted.editor, () => deleted.editor.deleteSelected())
  })
})

describe('steps of component edits are data', () => {
  test('a component made from a selection, an instance of it, and a detach', async () => {
    const made = setup()
    made.editor.select([made.first.id])
    await expectStorableEdit(made.editor, () => made.editor.createComponentFromSelection())

    const placed = setup()
    placed.editor.select([placed.first.id])
    placed.editor.createComponentFromSelection()
    const componentId = expectDefined([...placed.editor.state.selectedIds][0])
    placed.editor.undo.clear()
    let instanceId: string | undefined
    await expectStorableEdit(placed.editor, () => {
      instanceId = placed.editor.createInstanceFromComponent(componentId, 300, 0) ?? undefined
    })
    placed.editor.undo.redo()
    placed.editor.undo.clear()
    placed.editor.select([expectDefined(instanceId)])
    await expectStorableEdit(placed.editor, () => placed.editor.detachInstance())
  })
})

describe('steps of variable and document edits are data', () => {
  test('variables: a rename, a value, a mode, a binding, and a removed collection', async () => {
    const renamed = setup()
    await expectStorableEdit(renamed.editor, () =>
      renamed.editor.renameVariable(renamed.brand.id, 'Primary')
    )
    const valued = setup()
    await expectStorableEdit(valued.editor, () =>
      valued.editor.updateVariableValue(valued.brand.id, valued.collection.defaultModeId, {
        r: 0,
        g: 0,
        b: 1,
        a: 1
      })
    )
    const moded = setup()
    await expectStorableEdit(moded.editor, () => moded.editor.addMode(moded.collection.id, 'Dark'))
    const bound = setup()
    await expectStorableEdit(bound.editor, () =>
      bound.editor.bindVariable(bound.second.id, 'fills/0/color', bound.brand.id)
    )
    const removed = setup()
    await expectStorableEdit(removed.editor, () =>
      removed.editor.removeCollection(removed.collection.id)
    )
  })

  test('a guide, a status, a compression, and a thumbnail', async () => {
    const guided = setup()
    await expectStorableEdit(guided.editor, () => guided.editor.addGuide(guided.pageId, 'x', 120))
    const reviewed = setup()
    writeStatusWorkflow(reviewed.graph, STATUS_WORKFLOW_PRESETS.review)
    const section = reviewed.graph.createNode('SECTION', reviewed.pageId, { name: 'Flow' })
    reviewed.editor.undo.clear()
    await expectStorableEdit(reviewed.editor, () =>
      reviewed.editor.setStatus([section.id], 'in-review')
    )
    const compressed = setup()
    await expectStorableEdit(compressed.editor, () =>
      compressed.editor.setFigCompression('smallest')
    )
    const thumbnail = setup()
    const frame = thumbnail.graph.createNode('FRAME', thumbnail.pageId, { width: 100, height: 100 })
    thumbnail.editor.undo.clear()
    await expectStorableEdit(thumbnail.editor, () =>
      thumbnail.editor.setDocumentThumbnailNode(frame.id)
    )
  })

  test('a color profile assigned and converted', async () => {
    const assigned = setup()
    await expectStorableEdit(assigned.editor, () =>
      assigned.editor.setDocumentColorSpace('display-p3', 'assign')
    )
    const converted = setup()
    await expectStorableEdit(converted.editor, () =>
      converted.editor.setDocumentColorSpace('display-p3', 'convert')
    )
  })
})
