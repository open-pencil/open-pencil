import { expect, setSystemTime, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createShaderPaint, withShaderPaints } from '@open-pencil/scene-graph/shaders'

import { createDocumentChanges } from '@/app/document/io/changes'

test('edits, undo, renames, and a room note when the document was edited; opening does not', () => {
  const editor = createEditor()
  const changes = createDocumentChanges(editor)
  const at = (time: number) => setSystemTime(new Date(time))
  try {
    editor.requestRender()
    editor.clearSelection()
    editor.undo.clear()
    expect(changes.editedAt()).toBeNull()

    at(1_000)
    const id = editor.createShape('RECTANGLE', 0, 0, 100, 100)
    expect(changes.editedAt()).toBe(1_000)
    at(2_000)
    editor.undo.undo()
    expect(changes.editedAt()).toBe(2_000)
    at(3_000)
    editor.undo.redo()
    expect(changes.editedAt()).toBe(3_000)

    // A change no step records, as renaming a page, is an edit too.
    at(4_000)
    editor.graph.updateNode(id, { name: 'Renamed' })
    expect(changes.editedAt()).toBe(4_000)

    // A room's change is an edit to the document, though not one of ours to save.
    changes.markSaved()
    at(5_000)
    changes.adopt(() => editor.graph.updateNode(id, { name: 'Renamed in the room' }))
    expect(changes.editedAt()).toBe(5_000)
    expect(changes.hasUnsavedChanges()).toBe(false)

    // Another document replacing it has no edit here yet, and clearing history is none.
    at(6_000)
    editor.replaceGraph(new SceneGraph())
    editor.undo.clear()
    expect(changes.editedAt()).toBeNull()
  } finally {
    setSystemTime()
    changes.dispose()
    editor.dispose()
  }
})

test('a shader frame drawn as a document opens is no edit, and leaves it saved', async () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const node = graph.createNode('RECTANGLE', page.id, { width: 40, height: 20 })
  const { paint, shader } = createShaderPaint({ components: [{ type: 'Aurora' }] })
  graph.updateNode(node.id, {
    fills: [paint],
    pluginData: withShaderPaints(node, [paint], [shader])
  })
  const editor = createEditor({
    shaderRasterizer: { render: () => Promise.resolve(new Uint8Array([1])) }
  })
  const changes = createDocumentChanges(editor)
  try {
    editor.replaceGraph(graph)
    changes.markSaved()
    const layout = changes.layoutRevision()
    await editor.drawPageShaderFrames(page.id)
    expect(editor.graph.images.get(shader.image)).toEqual(new Uint8Array([1]))
    expect(changes.editedAt()).toBeNull()
    expect(changes.hasUnsavedChanges()).toBe(false)
    // A recovery copy still follows it, as it follows layout.
    expect(changes.layoutRevision()).toBeGreaterThan(layout)
  } finally {
    changes.dispose()
    editor.dispose()
  }
})
