import { expect, test } from 'bun:test'

import { computed, effectScope } from 'vue'

import { applySampledColor, createEditor } from '@open-pencil/core'
import { exportFigFile, parseFigFile, populateFigPage } from '@open-pencil/core/io/formats/fig'
import { computeAllLayouts } from '@open-pencil/core/layout'
import { fontManager } from '@open-pencil/core/text'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'

import { createDocumentChanges } from '@/app/document/io/changes'

import { createTypographyActions } from '#vue/controls/typography/actions'
import { createTypographyAxes } from '#vue/controls/typography/axes'

test('repainting and selection do not dirty a document; content mutations do', () => {
  const editor = createEditor()
  const changes = createDocumentChanges(editor)
  try {
    editor.requestRender()
    editor.requestRepaint()
    editor.clearSelection()
    expect(changes.hasUnsavedChanges()).toBe(false)
    editor.createShape('RECTANGLE', 0, 0, 100, 100)
    expect(changes.hasUnsavedChanges()).toBe(true)
    changes.markSaved()
    expect(changes.hasUnsavedChanges()).toBe(false)
    editor.undo.push({ label: 'Variable edit', changes: [] })
    expect(changes.hasUnsavedChanges()).toBe(true)
  } finally {
    changes.dispose()
    editor.dispose()
  }
})

test('opening a graph is not an edit, but a variable collection added after it is', () => {
  const editor = createEditor()
  const changes = createDocumentChanges(editor)
  try {
    editor.replaceGraph(new SceneGraph())
    editor.undo.clear()
    expect(changes.hasUnsavedDocumentEdits()).toBe(false)

    editor.recordEdit({ label: 'Add collection' }, () => editor.graph.createCollection('Tokens'))
    expect(changes.hasUnsavedChanges()).toBe(true)
    expect(changes.hasUnsavedDocumentEdits()).toBe(true)
    editor.undo.undo()
    expect(changes.hasUnsavedDocumentEdits()).toBe(false)
  } finally {
    changes.dispose()
    editor.dispose()
  }
})

test('saving an earlier revision cannot clear edits made while exporting or picking a file', () => {
  const editor = createEditor()
  const changes = createDocumentChanges(editor)
  try {
    editor.createShape('RECTANGLE', 0, 0, 100, 100)
    const saving = changes.capture()
    editor.createShape('ELLIPSE', 0, 0, 100, 100)
    changes.markSaved(saving)
    expect(changes.hasUnsavedChanges()).toBe(true)
    changes.markSaved()
    expect(changes.hasUnsavedChanges()).toBe(false)
    changes.markChanged()
    expect(changes.hasUnsavedChanges()).toBe(true)
  } finally {
    changes.dispose()
    editor.dispose()
  }
})

test("layout's changes count apart from edits, as text measured once its fonts arrive", () => {
  const editor = createEditor()
  const changes = createDocumentChanges(editor)
  try {
    const id = editor.createShape('TEXT', 0, 0, 100, 100)
    changes.markSaved()
    const revision = changes.revision()
    const layout = changes.layoutRevision()
    editor.graph.withLayoutMutations(() => editor.graph.updateNode(id, { height: 24 }))
    expect(changes.layoutRevision()).toBeGreaterThan(layout)
    expect(changes.revision()).toBe(revision)
    expect(changes.hasUnsavedChanges()).toBe(false)
  } finally {
    changes.dispose()
    editor.dispose()
  }
})

test('laying out a page does not dirty a document; an edit that relays it out does', () => {
  const editor = createEditor()
  const changes = createDocumentChanges(editor)
  try {
    const page = editor.state.currentPageId
    const row = editor.graph.createNode('FRAME', page, {
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'HUG',
      itemSpacing: 8,
      width: 10,
      height: 10
    })
    editor.graph.createNode('RECTANGLE', row.id, { width: 40, height: 20 })
    editor.graph.createNode('RECTANGLE', row.id, { width: 40, height: 20 })
    changes.markSaved()

    computeAllLayouts(editor.graph, page)
    expect(editor.graph.getNode(row.id)?.width).toBe(88)
    expect(changes.hasUnsavedChanges()).toBe(false)

    editor.graph.updateNode(row.id, { itemSpacing: 16 })
    computeAllLayouts(editor.graph, page)
    expect(changes.hasUnsavedChanges()).toBe(true)
  } finally {
    changes.dispose()
    editor.dispose()
  }
})

test("loading a page's layers from the opened file does not dirty a document", async () => {
  await initCodec()
  const source = new SceneGraph()
  source.createNode('RECTANGLE', source.addPage('Second').id, { name: 'Loaded later' })
  const bytes = await exportFigFile(source)
  const graph = await parseFigFile(bytes.slice().buffer, { populate: 'first-page' })
  const editor = createEditor({ graph })
  const changes = createDocumentChanges(editor)
  try {
    const page = graph.getPages()[1]
    expect(populateFigPage(graph, page.id)).toBe(true)
    computeAllLayouts(graph, page.id)
    expect(graph.getChildren(page.id)).toHaveLength(1)
    expect(changes.hasUnsavedChanges()).toBe(false)

    editor.graph.createNode('RECTANGLE', page.id, { width: 10, height: 10 })
    expect(changes.hasUnsavedChanges()).toBe(true)
  } finally {
    changes.dispose()
    editor.dispose()
  }
})

/** Lets the tracker tell a change outside the history from one a step follows in its task. */
const settle = () =>
  new Promise<void>((resolve) => {
    queueMicrotask(resolve)
  })

type Changes = ReturnType<typeof createDocumentChanges>

/** A saved document holding one rectangle, resized once with undo before it was saved. */
async function withSavedRectangle(
  run: (editor: ReturnType<typeof createEditor>, id: string, changes: Changes) => Promise<void>
) {
  const editor = createEditor()
  const page = editor.state.currentPageId
  const id = editor.graph.createNode('RECTANGLE', page, { width: 10 }).id
  const changes = createDocumentChanges(editor)
  try {
    editor.updateNodeWithUndo(id, { width: 20 }, 'Resize')
    await settle()
    changes.markSaved()
    await run(editor, id, changes)
  } finally {
    changes.dispose()
    editor.dispose()
  }
}

test('an edit joining the saved step by its coalesce key leaves the document unsaved', async () => {
  const editor = createEditor()
  const id = editor.graph.createNode('RECTANGLE', editor.state.currentPageId).id
  const changes = createDocumentChanges(editor)
  const drag = (x: number) =>
    editor.recordEdit({ label: 'Drag', coalesceKey: 'drag' }, () =>
      editor.graph.updateNode(id, { x })
    )
  try {
    drag(1)
    await settle()
    changes.markSaved()
    // A drag going on after the save joins the step the save was at.
    drag(2)
    await settle()
    expect(changes.hasUnsavedChanges()).toBe(true)
  } finally {
    changes.dispose()
    editor.dispose()
  }
})

test('a history stored and loaded back still knows the step the document was saved at', async () => {
  await withSavedRectangle(async (editor, _id, changes) => {
    // As a hibernated tab brings its history back: copies of the steps, not the steps themselves.
    editor.undo.load(structuredClone(editor.undo.stacks))
    await settle()
    expect(changes.hasUnsavedChanges()).toBe(false)
    editor.undoAction()
    await settle()
    expect(changes.hasUnsavedChanges()).toBe(true)
    editor.redoAction()
    await settle()
    expect(changes.hasUnsavedChanges()).toBe(false)
  })
})

test('undoing or redoing back to the saved state saves the document again', async () => {
  await withSavedRectangle(async (editor, id, changes) => {
    const states: boolean[] = []
    const record = async () => {
      await settle()
      states.push(changes.hasUnsavedChanges())
    }
    editor.updateNodeWithUndo(id, { width: 30 }, 'Resize')
    await record()
    editor.undoAction()
    await record()
    editor.undoAction()
    await record()
    editor.redoAction()
    await record()
    expect(states).toEqual([true, false, true, false])
  })
})

test('an eyedropper sample is one saved-state step, and one that changes nothing is none', async () => {
  await withSavedRectangle(async (editor, id, changes) => {
    const red = { r: 1, g: 0, b: 0, a: 1 }
    editor.select([id])
    const states: boolean[] = []
    const record = async () => {
      await settle()
      states.push(changes.hasUnsavedChanges())
    }
    applySampledColor(editor, red)
    await record()
    editor.undoAction()
    await record()
    editor.redoAction()
    changes.markSaved()
    applySampledColor(editor, red)
    await record()
    expect(states).toEqual([true, false, false])
  })
})

test('a change outside the history keeps the document unsaved after undoing back', async () => {
  await withSavedRectangle(async (editor, id, changes) => {
    // A collaborator's change reaches the graph without a step of this tab's history.
    editor.graph.updateNode(id, { name: 'Renamed by a peer' })
    await settle()
    editor.updateNodeWithUndo(id, { width: 30 }, 'Resize')
    editor.undoAction()
    await settle()
    expect(changes.hasUnsavedChanges()).toBe(true)
  })
})

test('a collaborator change during an open edit stays unsaved after undoing back', async () => {
  await withSavedRectangle(async (editor, id, changes) => {
    const close = editor.undo.openEdit()
    editor.graph.runOutsideEdits(() => editor.graph.updateNode(id, { name: 'Renamed by a peer' }))
    await settle()
    editor.updateNodeWithUndo(id, { width: 30 }, 'Resize')
    close()
    editor.undoAction()
    await settle()
    expect(changes.hasUnsavedChanges()).toBe(true)
  })
})

test('a nudge, whose step waits for the keys to pause, undone back leaves the document saved', async () => {
  await withSavedRectangle(async (editor, id, changes) => {
    editor.select([id])
    editor.nudgeSelected(1, 0)
    await settle()
    editor.flushNudge()
    expect(changes.hasUnsavedChanges()).toBe(true)
    editor.undoAction()
    await settle()
    expect(editor.graph.getNode(id)?.x).toBe(0)
    expect(changes.hasUnsavedChanges()).toBe(false)
  })
})

test('changes typed while editing text belong to the step the edit records when it ends', async () => {
  await withSavedRectangle(async (editor, id, changes) => {
    // Typing resizes the layer as it goes; the text edit records one step when it is committed.
    editor.state.editingTextId = id
    editor.graph.updateNode(id, { name: 'Typing', width: 31 })
    await settle()
    editor.graph.updateNode(id, { name: 'Typing more', width: 47 })
    await settle()
    expect(changes.hasUnsavedChanges()).toBe(true)

    editor.state.editingTextId = null
    editor.commitNodeUpdate(id, { name: 'Rectangle', width: 20 }, 'Edit text')
    await settle()
    expect(changes.hasUnsavedChanges()).toBe(true)

    editor.undoAction()
    await settle()
    expect(changes.hasUnsavedChanges()).toBe(false)
  })
})

test('a save that finishes after an earlier one still returns to saved by undo', async () => {
  await withSavedRectangle(async (editor, id, changes) => {
    // An autosave starts, then a manual save starts after another edit; the autosave ends first.
    editor.updateNodeWithUndo(id, { width: 30 }, 'Resize')
    await settle()
    const autosave = changes.capture()
    editor.updateNodeWithUndo(id, { width: 40 }, 'Resize')
    await settle()
    const manualSave = changes.capture()
    changes.markSaved(autosave)
    changes.markSaved(manualSave)
    expect(changes.hasUnsavedChanges()).toBe(false)

    editor.updateNodeWithUndo(id, { width: 50 }, 'Resize')
    editor.undoAction()
    await settle()
    expect(changes.hasUnsavedChanges()).toBe(false)
  })
})

test('a save that fails releases its revision, but not a save of the same revision still running', async () => {
  await withSavedRectangle(async (editor, id, changes) => {
    // A manual save and an autosave start from the same revision; the manual save fails.
    editor.updateNodeWithUndo(id, { width: 30 }, 'Resize')
    await settle()
    const manualSave = changes.capture()
    const autosave = changes.capture()
    changes.release(manualSave)
    changes.markSaved(autosave)
    expect(changes.hasUnsavedChanges()).toBe(false)

    editor.updateNodeWithUndo(id, { width: 50 }, 'Resize')
    editor.undoAction()
    await settle()
    expect(changes.hasUnsavedChanges()).toBe(false)
  })
})

test('two saves of the same revision that both succeed keep its history', async () => {
  await withSavedRectangle(async (editor, id, changes) => {
    editor.updateNodeWithUndo(id, { width: 30 }, 'Resize')
    await settle()
    const manualSave = changes.capture()
    const autosave = changes.capture()
    changes.markSaved(manualSave)
    changes.markSaved(autosave)
    expect(changes.hasUnsavedChanges()).toBe(false)

    editor.updateNodeWithUndo(id, { width: 50 }, 'Resize')
    editor.undoAction()
    await settle()
    expect(changes.hasUnsavedChanges()).toBe(false)
  })
})

test('an edit made after undoing past the save leaves the saved state out of reach', async () => {
  await withSavedRectangle(async (editor, id, changes) => {
    editor.undoAction()
    editor.updateNodeWithUndo(id, { width: 40 }, 'Resize')
    editor.undoAction()
    await settle()
    expect(changes.hasUnsavedChanges()).toBe(true)
  })
})

test('undoing every arrange command returns a document to saved', async () => {
  const editor = createEditor()
  const changes = createDocumentChanges(editor)
  try {
    const ids = [0, 20, 40].map(
      (x) =>
        editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
          x,
          y: x / 2,
          width: 100,
          height: 70
        }).id
    )
    changes.markSaved()
    await editor.arrangeNodes(ids, { layout: 'spread' })
    editor.tidyNodes(ids)
    editor.packNodes(ids, 'horizontal')
    await Promise.resolve()
    expect(changes.hasUnsavedChanges()).toBe(true)

    editor.undo.undo()
    editor.undo.undo()
    editor.undo.undo()
    await Promise.resolve()
    expect(changes.hasUnsavedChanges()).toBe(false)
  } finally {
    changes.dispose()
    editor.dispose()
  }
})

test('a dragged typography field undone back leaves the document saved', async () => {
  await fontManager.loadFont('Inter', 'Regular')
  const editor = createEditor()
  const text = editor.graph.createNode('TEXT', editor.state.currentPageId, {
    text: 'a',
    fontFamily: 'Inter'
  })
  const changes = createDocumentChanges(editor)
  const scope = effectScope()
  const nodes = computed(() => [editor.graph.getNode(text.id) ?? text])
  const controls = scope.run(() => ({
    actions: createTypographyActions({
      editor,
      nodes,
      activeFormatting: computed(() => []),
      supports: () => true,
      options: {}
    }),
    axes: createTypographyAxes(editor, nodes)
  }))
  if (!controls) throw new Error('Expected the typography controls')
  // Each drag step previews in a task of its own, as pointer moves do.
  const nextTask = () =>
    new Promise((resolve) => {
      setTimeout(resolve, 0)
    })
  try {
    changes.markSaved()
    controls.actions.updateProp('fontSize', 20)
    await nextTask()
    controls.actions.updateProp('fontSize', 24)
    await nextTask()
    controls.actions.commitProp('fontSize', 24, 14)
    controls.axes.previewAxis('wght', 500)
    await nextTask()
    controls.axes.setAxis('wght', 600)
    await nextTask()
    expect(changes.hasUnsavedChanges()).toBe(true)
    editor.undoAction()
    editor.undoAction()
    await nextTask()
    expect(changes.hasUnsavedChanges()).toBe(false)
  } finally {
    scope.stop()
    changes.dispose()
    editor.dispose()
  }
})

test('instances following an undone component edit leave the document saved', async () => {
  const editor = createEditor()
  const changes = createDocumentChanges(editor)
  try {
    const page = editor.state.currentPageId
    const component = editor.graph.createNode('COMPONENT', page, {
      layoutMode: 'VERTICAL',
      itemSpacing: 8,
      width: 200,
      height: 100
    })
    editor.graph.createNode('RECTANGLE', component.id, { width: 40, height: 20 })
    const instance = editor.graph.createInstance(component.id, page, { x: 300 })
    if (!instance) throw new Error('The component has no instance')
    await settle()
    changes.markSaved()

    editor.updateNodeWithUndo(component.id, { itemSpacing: 24 }, 'Spacing')
    await settle()
    expect(editor.graph.getNode(instance.id)?.itemSpacing).toBe(24)
    expect(changes.hasUnsavedChanges()).toBe(true)

    editor.undoAction()
    await settle()
    await settle()
    expect(editor.graph.getNode(instance.id)?.itemSpacing).toBe(8)
    expect(changes.hasUnsavedChanges()).toBe(false)
  } finally {
    changes.dispose()
    editor.dispose()
  }
})

test('a failed edit or a cancelled drag leaves a saved document saved', async () => {
  const editor = createEditor()
  const changes = createDocumentChanges(editor)
  try {
    const page = editor.state.currentPageId
    const card = editor.graph.createNode('RECTANGLE', page, { x: 0, width: 10, height: 10 })
    changes.markSaved()

    await expect(
      editor.recordEditAsync({ label: 'Agent: eval' }, async () => {
        editor.graph.updateNode(card.id, { x: 40 })
        await Promise.resolve()
        throw new Error('failed part way')
      })
    ).rejects.toThrow('failed part way')
    await Promise.resolve()
    expect(changes.hasUnsavedChanges()).toBe(false)

    editor.undo.beginBatch('Drag')
    editor.recordEdit({ label: 'Move' }, () => editor.graph.updateNode(card.id, { x: 25 }))
    editor.undo.rollbackBatch()
    await Promise.resolve()
    expect(editor.graph.getNode(card.id)?.x).toBe(0)
    expect(changes.hasUnsavedChanges()).toBe(false)
  } finally {
    changes.dispose()
    editor.dispose()
  }
})

test('a cancelled drag hides neither an edit still open nor one already made', async () => {
  const editor = createEditor()
  const changes = createDocumentChanges(editor)
  try {
    const page = editor.state.currentPageId
    const card = editor.graph.createNode('RECTANGLE', page, { x: 0, width: 10, height: 10 })
    const other = editor.graph.createNode('RECTANGLE', page, { x: 0, width: 10, height: 10 })
    changes.markSaved()
    const download = Promise.withResolvers<undefined>()
    const agent = editor.recordEditAsync({ label: 'Agent: render' }, async () => {
      editor.graph.updateNode(card.id, { x: 40 })
      await editor.graph.waitOutsideEdit(download.promise)
    })

    editor.undo.beginBatch('Drag')
    editor.recordEdit({ label: 'Move' }, () => editor.graph.updateNode(other.id, { x: 25 }))
    editor.undo.rollbackBatch()
    await Promise.resolve()
    expect(changes.hasUnsavedChanges()).toBe(true)

    download.resolve(undefined)
    await agent
    expect(changes.hasUnsavedChanges()).toBe(true)
    editor.undo.beginBatch('Drag')
    editor.recordEdit({ label: 'Move' }, () => editor.graph.updateNode(other.id, { x: 25 }))
    editor.undo.rollbackBatch()
    await Promise.resolve()
    expect(changes.hasUnsavedChanges()).toBe(true)
    editor.undo.undo()
    expect(changes.hasUnsavedChanges()).toBe(false)
  } finally {
    changes.dispose()
    editor.dispose()
  }
})

test('an edit whose layers were renamed while it waited keeps what it changed unsaved', async () => {
  const editor = createEditor()
  const changes = createDocumentChanges(editor)
  try {
    const page = editor.state.currentPageId
    const card = editor.graph.createNode('RECTANGLE', page, { x: 0, width: 10, height: 10 })
    const font = Promise.withResolvers<undefined>()
    const agent = editor.recordEditAsync({ label: 'Agent: render' }, async () => {
      editor.graph.updateNode(card.id, { x: 40 })
      await editor.graph.waitOutsideEdit(font.promise)
      editor.graph.createNode('RECTANGLE', page, { width: 20, height: 20 })
    })
    editor.recordEdit({ label: 'Rename' }, () =>
      editor.graph.renameNodes(new Map([[card.id, 'renamed']]))
    )
    changes.markSaved()

    font.resolve(undefined)
    await agent
    await Promise.resolve()
    // No step records the layer the edit added, so only a save settles it.
    expect(changes.hasUnsavedChanges()).toBe(true)
  } finally {
    changes.dispose()
    editor.dispose()
  }
})

test('an edit that changes nothing does not hide a change made outside the history', async () => {
  const editor = createEditor()
  const changes = createDocumentChanges(editor)
  try {
    const card = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, { x: 0 })
    changes.markSaved()
    editor.graph.updateNode(card.id, { x: 25 })
    editor.recordEdit({ label: 'Read' }, () => undefined)
    await Promise.resolve()
    expect(changes.hasUnsavedChanges()).toBe(true)
  } finally {
    changes.dispose()
    editor.dispose()
  }
})

test('an edit that changes nothing while text is typed keeps the typing unsaved', async () => {
  await withSavedRectangle(async (editor, id, changes) => {
    // An agent's read-only script runs while the user is still typing, before the typing's step.
    editor.state.editingTextId = id
    editor.graph.updateNode(id, { name: 'Typing' })
    await settle()
    editor.recordEdit({ label: 'Agent: eval' }, () => undefined)
    await settle()
    expect(changes.hasUnsavedChanges()).toBe(true)
  })
})
