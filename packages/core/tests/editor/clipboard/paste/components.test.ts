import { afterEach, describe, expect, test } from 'bun:test'

import { createEditor, type Editor } from '@open-pencil/core'
import type { Fill, SceneGraph } from '@open-pencil/scene-graph'
import type { Color } from '@open-pencil/scene-graph/primitives'
import { expectDefined } from '@open-pencil/test-support/assert'

const editors: Editor[] = []

afterEach(() => {
  for (const editor of editors.splice(0)) editor.dispose()
})

function openEditor() {
  const editor = createEditor({ getViewportSize: () => ({ width: 800, height: 600 }) })
  editors.push(editor)
  return editor
}

const BLUE: Color = { r: 0, g: 0.4, b: 1, a: 1 }
const RED: Color = { r: 1, g: 0, b: 0, a: 1 }
const GREEN: Color = { r: 0, g: 0.8, b: 0.2, a: 1 }

function solidFill(color: Color): Fill[] {
  return [{ type: 'SOLID', color, opacity: 1, visible: true }]
}

/** A component set with a Small variant holding a Label text layer, plus a target frame. */
function variantSetup() {
  const editor = openEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const set = graph.createNode('COMPONENT_SET', page, {
    name: 'Button',
    x: 40,
    y: 40,
    width: 300,
    height: 160
  })
  const variant = graph.createNode('COMPONENT', set.id, {
    name: 'Size=Small',
    x: 20,
    y: 20,
    width: 100,
    height: 40,
    cornerRadius: 4,
    fills: solidFill(BLUE),
    componentPropertyValues: { Size: 'Small' }
  })
  const label = graph.createNode('TEXT', variant.id, {
    name: 'Label',
    text: 'Save',
    fontSize: 14,
    width: 60,
    height: 20
  })
  const frame = graph.createNode('FRAME', page, {
    name: 'Screen',
    x: 400,
    y: 40,
    width: 300,
    height: 300
  })
  return { editor, graph, page, set, variant, label, frame }
}

async function copyNodes(editor: Editor, ids: string[]) {
  editor.select(ids)
  return expectDefined((await editor.prepareCopy()).snapshot, 'clipboard snapshot')
}

function selectedNode(editor: Editor) {
  const [id] = editor.state.selectedIds
  return expectDefined(editor.graph.getNode(id), 'selected node')
}

describe('pasting components and variants', () => {
  test('pasting a copied variant into a frame creates an instance linked to the original variant', async () => {
    const { editor, graph, set, variant, label, frame } = variantSetup()
    const snapshot = await copyNodes(editor, [variant.id])

    editor.select([frame.id])
    await editor.pasteSnapshot(snapshot)

    const pasted = selectedNode(editor)
    expect(pasted.type).toBe('INSTANCE')
    expect(pasted.componentId).toBe(variant.id)
    expect(pasted.parentId).toBe(frame.id)
    expect(pasted.fills[0]?.color).toEqual(BLUE)
    expect(graph.getChildren(set.id).map((child) => child.id)).toEqual([variant.id])

    // Editing the original variant propagates to the pasted instance.
    graph.updateNode(variant.id, { cornerRadius: 12 })
    graph.updateNode(label.id, { text: 'Updated' })
    graph.syncInstances(variant.id)

    expect(pasted.cornerRadius).toBe(12)
    expect(graph.getChildren(pasted.id)[0]?.text).toBe('Updated')
  })

  test('pasting a copied variant onto the page with nothing selected creates an instance on the page', async () => {
    const { editor, graph, page, set, variant } = variantSetup()
    const snapshot = await copyNodes(editor, [variant.id])

    editor.select([])
    await editor.pasteSnapshot(snapshot)

    const pasted = selectedNode(editor)
    expect(pasted.type).toBe('INSTANCE')
    expect(pasted.componentId).toBe(variant.id)
    expect(pasted.parentId).toBe(page)
    expect(graph.getChildren(set.id).map((child) => child.id)).toEqual([variant.id])
  })

  test('Paste here places a copied variant as an instance centered on the cursor', async () => {
    const { editor, page, variant } = variantSetup()
    const snapshot = await copyNodes(editor, [variant.id])

    editor.select([])
    await editor.pasteSnapshot(snapshot, { x: 500, y: 250 })

    const pasted = selectedNode(editor)
    expect(pasted.type).toBe('INSTANCE')
    expect(pasted.componentId).toBe(variant.id)
    expect(pasted.parentId).toBe(page)
    expect(pasted.x).toBe(450)
    expect(pasted.y).toBe(230)
  })

  test('changes made to the original variant after copying are preserved on the pasted instance as overrides', async () => {
    const { editor, graph, variant, label, frame } = variantSetup()
    const snapshot = await copyNodes(editor, [variant.id])

    // Edit the original variant and its child after copying.
    graph.updateNode(variant.id, { fills: solidFill(RED), width: 140 })
    graph.updateNode(label.id, { text: 'Submit' })

    editor.select([frame.id])
    await editor.pasteSnapshot(snapshot)

    const pasted = selectedNode(editor)
    const pastedLabel = expectDefined(graph.getChildren(pasted.id)[0], 'pasted label')
    expect(pasted.type).toBe('INSTANCE')
    expect(pasted.componentId).toBe(variant.id)
    expect(pasted.fills[0]?.color).toEqual(BLUE)
    expect(pasted.width).toBe(100)
    expect(pastedLabel.text).toBe('Save')

    // Subsequent edits to unedited fields sync, while overridden fields stay at the copied state.
    graph.updateNode(variant.id, { cornerRadius: 16, fills: solidFill(GREEN) })
    graph.updateNode(label.id, { fontSize: 18, text: 'Confirm' })
    graph.syncInstances(variant.id)

    expect(pasted.cornerRadius).toBe(16)
    expect(pasted.fills[0]?.color).toEqual(BLUE)
    expect(pasted.width).toBe(100)
    expect(pastedLabel.fontSize).toBe(18)
    expect(pastedLabel.text).toBe('Save')
  })

  test('pasting a copied variant into a component set keeps a full component copy', async () => {
    const { editor, graph, set, variant } = variantSetup()
    const snapshot = await copyNodes(editor, [variant.id])

    editor.select([set.id])
    await editor.pasteSnapshot(snapshot)

    const pasted = selectedNode(editor)
    expect(pasted.type).toBe('COMPONENT')
    expect(pasted.id).not.toBe(variant.id)
    expect(pasted.parentId).toBe(set.id)
    expect(pasted.componentId).toBeNull()
    expect(graph.getChildren(set.id)).toHaveLength(2)
  })

  test('pasting a copied variant while it is still selected climbs out of its set onto the page', async () => {
    const { editor, page, variant } = variantSetup()
    const snapshot = await copyNodes(editor, [variant.id])

    editor.select([variant.id])
    await editor.pasteSnapshot(snapshot)

    const pasted = selectedNode(editor)
    expect(pasted.type).toBe('INSTANCE')
    expect(pasted.componentId).toBe(variant.id)
    expect(pasted.parentId).toBe(page)
  })

  test('pasting a copied variant into another component creates a nested instance', async () => {
    const { editor, graph, page, variant } = variantSetup()
    const dialog = graph.createNode('COMPONENT', page, {
      name: 'Dialog',
      x: 400,
      y: 400,
      width: 300,
      height: 200
    })
    const snapshot = await copyNodes(editor, [variant.id])

    editor.select([dialog.id])
    await editor.pasteSnapshot(snapshot)

    const pasted = selectedNode(editor)
    expect(pasted.type).toBe('INSTANCE')
    expect(pasted.componentId).toBe(variant.id)
    expect(pasted.parentId).toBe(dialog.id)
  })

  test('pasting a standalone main component creates an instance outside component sets and a variant inside one', async () => {
    const { editor, graph, page, set, frame } = variantSetup()
    const badge = graph.createNode('COMPONENT', page, {
      name: 'Badge',
      x: 40,
      y: 260,
      width: 80,
      height: 24,
      fills: solidFill(BLUE)
    })
    const snapshot = await copyNodes(editor, [badge.id])

    editor.select([frame.id])
    await editor.pasteSnapshot(snapshot)
    const inFrame = selectedNode(editor)
    expect(inFrame.type).toBe('INSTANCE')
    expect(inFrame.componentId).toBe(badge.id)
    expect(inFrame.parentId).toBe(frame.id)

    editor.select([set.id])
    await editor.pasteSnapshot(snapshot)
    const inSet = selectedNode(editor)
    expect(inSet.type).toBe('COMPONENT')
    expect(inSet.parentId).toBe(set.id)
  })

  test('falls back to a component definition after the original is deleted or in another document', async () => {
    const { editor, graph, variant, frame } = variantSetup()
    const snapshot = await copyNodes(editor, [variant.id])

    const otherEditor = openEditor()
    await otherEditor.pasteSnapshot(snapshot)
    const crossDoc = selectedNode(otherEditor)
    expect(crossDoc.type).toBe('COMPONENT')
    expect(crossDoc.componentId).toBeNull()

    graph.deleteNode(variant.id)
    editor.select([frame.id])
    await editor.pasteSnapshot(snapshot)
    const afterDelete = selectedNode(editor)
    expect(afterDelete.type).toBe('COMPONENT')
    expect(afterDelete.parentId).toBe(frame.id)
    expect(afterDelete.componentId).toBeNull()
  })

  test('pasting a variant together with an instance of it keeps both linked to the original variant', async () => {
    const { editor, graph, page, variant, frame } = variantSetup()
    const existing = expectDefined(
      graph.createInstance(variant.id, page, { x: 200, y: 260 }),
      'existing instance'
    )
    const snapshot = await copyNodes(editor, [variant.id, existing.id])

    editor.select([frame.id])
    await editor.pasteSnapshot(snapshot)

    const pasted = [...editor.state.selectedIds].map((id) =>
      expectDefined(graph.getNode(id), 'pasted node')
    )
    expect(pasted).toHaveLength(2)
    expect(pasted.every((node) => node.type === 'INSTANCE')).toBe(true)
    expect(pasted.every((node) => node.componentId === variant.id)).toBe(true)
  })

  test('pasting a variant with a bound fill into another mode resolves that mode without recording a fill override', async () => {
    const { editor, graph, page, variant } = variantSetup()
    const { collection, dark, tone } = themeSetup(graph)
    editor.bindVariable(variant.id, 'fills/0/color', tone.id)

    const darkFrame = graph.createNode('FRAME', page, {
      name: 'Dark',
      x: 400,
      y: 400,
      width: 240,
      height: 200,
      variableModes: { [collection.id]: dark }
    })

    const snapshot = await copyNodes(editor, [variant.id])
    editor.select([darkFrame.id])
    await editor.pasteSnapshot(snapshot)

    const pasted = selectedNode(editor)
    expect(pasted.type).toBe('INSTANCE')
    expect(pasted.componentId).toBe(variant.id)
    expect(pasted.fills[0]?.color).toEqual(RED)
    expect(pasted.instanceOverrides.self.has('fills')).toBe(false)
  })

  test('paste to replace and undo/redo preserve variant instance behavior', async () => {
    const { editor, graph, variant, frame } = variantSetup()
    const target = graph.createNode('RECTANGLE', frame.id, {
      name: 'Placeholder',
      x: 20,
      y: 30,
      width: 80,
      height: 40
    })
    const snapshot = await copyNodes(editor, [variant.id])

    editor.select([target.id])
    await editor.pasteSnapshot(snapshot, undefined, { replaceSelection: true })

    const pasted = selectedNode(editor)
    expect(graph.getNode(target.id)).toBeUndefined()
    expect(pasted.type).toBe('INSTANCE')
    expect(pasted.componentId).toBe(variant.id)
    expect(pasted.parentId).toBe(frame.id)

    editor.undo.undo()
    expect(graph.getNode(pasted.id)).toBeUndefined()
    expect(graph.getNode(target.id)?.parentId).toBe(frame.id)
    expect([...editor.state.selectedIds]).toEqual([target.id])

    editor.undo.redo()
    expect(graph.getNode(target.id)).toBeUndefined()
    const redone = selectedNode(editor)
    expect(redone.type).toBe('INSTANCE')
    expect(redone.componentId).toBe(variant.id)
  })

  test('pasting a variant after its bound variable changes takes the updated color without a fill override', async () => {
    const { editor, graph, variant, frame } = variantSetup()
    const { light, tone } = themeSetup(graph)
    editor.bindVariable(variant.id, 'fills/0/color', tone.id)

    const snapshot = await copyNodes(editor, [variant.id])
    editor.updateVariableValue(tone.id, light, GREEN)

    editor.select([frame.id])
    await editor.pasteSnapshot(snapshot)

    const pasted = selectedNode(editor)
    expect(pasted.type).toBe('INSTANCE')
    expect(pasted.componentId).toBe(variant.id)
    expect(pasted.fills[0]?.color).toEqual(GREEN)
    expect(pasted.instanceOverrides.self.has('fills')).toBe(false)
  })

  test('falls back to a component definition when the original variant was deleted and kept on the internal page', async () => {
    const { editor, graph, page, variant, frame } = variantSetup()
    expectDefined(graph.createInstance(variant.id, page), 'existing instance')
    const snapshot = await copyNodes(editor, [variant.id])

    editor.select([variant.id])
    editor.deleteSelected()
    editor.select([frame.id])
    await editor.pasteSnapshot(snapshot)

    const pasted = selectedNode(editor)
    expect(pasted.type).toBe('COMPONENT')
    expect(pasted.parentId).toBe(frame.id)
    expect(pasted.componentId).toBeNull()
  })

  test('pasting a variant containing a nested component into that component climbs out to avoid a cycle', async () => {
    const { editor, graph, page, variant } = variantSetup()
    const icon = graph.createNode('COMPONENT', page, {
      name: 'Icon',
      x: 400,
      y: 400,
      width: 24,
      height: 24
    })
    expectDefined(graph.createInstance(icon.id, variant.id), 'nested icon')
    const snapshot = await copyNodes(editor, [variant.id])

    editor.select([icon.id])
    await editor.pasteSnapshot(snapshot)

    const pasted = selectedNode(editor)
    expect(pasted.type).toBe('INSTANCE')
    expect(pasted.componentId).toBe(variant.id)
    expect(pasted.parentId).toBe(page)
  })

  test('paste to replace a variant inside a component set keeps a full component copy', async () => {
    const { editor, graph, set, variant } = variantSetup()
    const other = graph.createNode('COMPONENT', set.id, {
      name: 'Size=Large',
      x: 150,
      y: 20,
      width: 120,
      height: 48,
      componentPropertyValues: { Size: 'Large' }
    })
    const snapshot = await copyNodes(editor, [variant.id])

    editor.select([other.id])
    await editor.pasteSnapshot(snapshot, undefined, { replaceSelection: true })

    const pasted = selectedNode(editor)
    expect(graph.getNode(other.id)).toBeUndefined()
    expect(pasted.type).toBe('COMPONENT')
    expect(pasted.parentId).toBe(set.id)
    expect(pasted.componentId).toBeNull()
  })

  test('paste to replace on a copied component preserves its main definition on the internal page', async () => {
    const { editor, graph, page } = variantSetup()
    const card = graph.createNode('COMPONENT', page, {
      name: 'Card',
      x: 100,
      y: 260,
      width: 120,
      height: 60,
      cornerRadius: 4
    })
    const snapshot = await copyNodes(editor, [card.id])

    editor.select([card.id])
    await editor.pasteSnapshot(snapshot, undefined, { replaceSelection: true })

    const pasted = selectedNode(editor)
    expect(pasted.type).toBe('INSTANCE')
    expect(pasted.componentId).toBe(card.id)
    expect(pasted.parentId).toBe(page)
    const preserved = expectDefined(graph.getNode(card.id), 'preserved main component')
    expect(graph.getNode(graph.pageOf(preserved.id) ?? '')?.internalOnly).toBe(true)

    graph.updateNode(card.id, { cornerRadius: 12 })
    graph.syncInstances(card.id)
    expect(pasted.cornerRadius).toBe(12)

    editor.undo.undo()
    expect(graph.getNode(pasted.id)).toBeUndefined()
    expect(graph.getNode(card.id)?.parentId).toBe(page)
  })

  function themeSetup(graph: SceneGraph) {
    const collection = graph.createCollection('Theme')
    const light = collection.defaultModeId
    const dark = expectDefined(graph.createMode(collection.id, 'Dark'), 'dark mode')
    const tone = graph.createVariable('Tone', 'COLOR', collection.id)
    tone.valuesByMode[light] = BLUE
    tone.valuesByMode[dark] = RED
    return { collection, light, dark, tone }
  }

  test('changing a bound color variable alpha after copy does not record a spurious fill override', async () => {
    const { editor, graph, variant, frame } = variantSetup()
    const { light, tone } = themeSetup(graph)
    tone.valuesByMode[light] = { ...BLUE, a: 0.5 }
    editor.bindVariable(variant.id, 'fills/0/color', tone.id)

    const snapshot = await copyNodes(editor, [variant.id])
    editor.updateVariableValue(tone.id, light, { ...BLUE, a: 1 })

    editor.select([frame.id])
    await editor.pasteSnapshot(snapshot)

    const pasted = selectedNode(editor)
    expect(pasted.type).toBe('INSTANCE')
    expect(pasted.fills[0]?.opacity).toBeCloseTo(1, 5)
    expect(pasted.instanceOverrides.self.has('fills')).toBe(false)
  })

  test('diffing bound variables preserves snapshot binding scales and clears newly added live scales', async () => {
    const { editor, graph, variant, frame } = variantSetup()
    const collection = graph.createCollection('Spacing')
    const pad = graph.createVariable('Pad', 'FLOAT', collection.id, 10)
    editor.bindVariable(variant.id, 'paddingLeft', pad.id)
    const originalScale = variant.variableBindingScales.paddingLeft

    const snapshot = await copyNodes(editor, [variant.id])
    graph.updateNode(variant.id, {
      variableBindingScales: { ...variant.variableBindingScales, paddingLeft: 2 }
    })

    editor.select([frame.id])
    await editor.pasteSnapshot(snapshot)

    const pasted = selectedNode(editor)
    expect(pasted.type).toBe('INSTANCE')
    expect(pasted.boundVariables.paddingLeft).toBe(pad.id)
    expect(pasted.variableBindingScales.paddingLeft).toBe(originalScale)
    expect(pasted.instanceOverrides.self.has('boundVariables/paddingLeft')).toBe(true)

    editor.updateVariableValue(pad.id, collection.defaultModeId, 12)
    expect(pasted.paddingLeft).toBe(12)

    // When the snapshot has no scale entry, a newly added live scale is cleared rather than kept.
    Reflect.deleteProperty(snapshot.nodes[0].variableBindingScales, 'paddingLeft')
    editor.select([frame.id])
    await editor.pasteSnapshot(snapshot)
    const withoutScale = selectedNode(editor)
    expect(withoutScale.variableBindingScales.paddingLeft).toBeUndefined()
  })

  test('restoring a rebound color variable resolves the snapshot binding in the destination mode', async () => {
    const { editor, graph, page, variant } = variantSetup()
    const { collection, dark, tone: varA } = themeSetup(graph)
    const varB = graph.createVariable('ToneB', 'COLOR', collection.id, GREEN)
    editor.bindVariable(variant.id, 'fills/0/color', varA.id)

    const darkFrame = graph.createNode('FRAME', page, {
      name: 'Dark',
      x: 400,
      y: 400,
      width: 240,
      height: 200,
      variableModes: { [collection.id]: dark }
    })

    const snapshot = await copyNodes(editor, [variant.id])
    editor.bindVariable(variant.id, 'fills/0/color', varB.id)

    editor.select([darkFrame.id])
    await editor.pasteSnapshot(snapshot)

    const pasted = selectedNode(editor)
    expect(pasted.type).toBe('INSTANCE')
    expect(pasted.boundVariables['fills/0/color']).toBe(varA.id)
    expect(pasted.fills[0]?.color).toEqual(RED)
  })

  test('restoring only variableModes repaints unchanged bound fills on the instance and its children', async () => {
    const { editor, graph, page, variant } = variantSetup()
    const { collection, light, dark, tone } = themeSetup(graph)

    const child = graph.createNode('RECTANGLE', variant.id, {
      name: 'Badge',
      width: 20,
      height: 20,
      fills: [{ type: 'SOLID', color: BLUE, opacity: 1, visible: true }]
    })
    editor.updateNodeWithUndo(
      variant.id,
      { variableModes: { [collection.id]: light } },
      'Set light'
    )
    editor.bindVariable(variant.id, 'fills/0/color', tone.id)
    editor.bindVariable(child.id, 'fills/0/color', tone.id)

    const snapshot = await copyNodes(editor, [variant.id])
    editor.updateNodeWithUndo(variant.id, { variableModes: { [collection.id]: dark } }, 'Set dark')
    expect(variant.fills[0]?.color).toEqual(RED)
    expect(child.fills[0]?.color).toEqual(RED)

    editor.select([page])
    await editor.pasteSnapshot(snapshot)

    const pasted = selectedNode(editor)
    expect(pasted.type).toBe('INSTANCE')
    expect(pasted.variableModes[collection.id]).toBe(light)
    expect(pasted.fills[0]?.color).toEqual(BLUE)
    expect(pasted.instanceOverrides.self.has('fills')).toBe(false)
    const pastedChild = graph.getChildren(pasted.id).find((node) => node.name === 'Badge')
    expect(pastedChild?.fills[0]?.color).toEqual(BLUE)
  })

  test('restoring fills and modes keeps snapshot fill edits while repainting unchanged bound strokes', async () => {
    const { editor, graph, page, variant } = variantSetup()
    const { collection, light, dark, tone } = themeSetup(graph)

    graph.updateNode(variant.id, {
      strokes: [
        { type: 'SOLID', color: BLUE, weight: 2, opacity: 1, visible: true, align: 'INSIDE' }
      ]
    })
    editor.updateNodeWithUndo(
      variant.id,
      { variableModes: { [collection.id]: light } },
      'Set light'
    )
    editor.bindVariable(variant.id, 'fills/0/color', tone.id)
    editor.bindVariable(variant.id, 'strokes/0/color', tone.id)
    editor.updateNodeWithUndo(
      variant.id,
      { fills: [{ type: 'SOLID', color: BLUE, opacity: 0.4, visible: true }] },
      'Edit fill opacity'
    )

    const snapshot = await copyNodes(editor, [variant.id])
    editor.updateNodeWithUndo(variant.id, { variableModes: { [collection.id]: dark } }, 'Set dark')
    expect(variant.fills[0]?.color).toEqual(RED)
    expect(variant.strokes[0]?.color).toEqual(RED)

    editor.select([page])
    await editor.pasteSnapshot(snapshot)

    const pasted = selectedNode(editor)
    expect(pasted.type).toBe('INSTANCE')
    expect(pasted.variableModes[collection.id]).toBe(light)
    expect(pasted.fills[0]?.opacity).toBeCloseTo(0.4, 5)
    expect(pasted.fills[0]?.color).toEqual(BLUE)
    expect(pasted.strokes[0]?.color).toEqual(BLUE)
  })
})
