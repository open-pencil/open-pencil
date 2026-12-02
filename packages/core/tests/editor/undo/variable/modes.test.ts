import { describe, expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { hasInstanceOverride } from '@open-pencil/scene-graph/instances'
import { setInstanceOverride } from '@open-pencil/scene-graph/instances/overrides'
import { expectDefined } from '@open-pencil/test-support/assert'

describe('variable mode undo', () => {
  test('setting a default mode moves it first, and undo restores the order', () => {
    const editor = createEditor()
    editor.graph.addCollection({
      id: 'theme',
      name: 'Theme',
      modes: [
        { modeId: 'light', name: 'Light' },
        { modeId: 'dim', name: 'Dim' },
        { modeId: 'dark', name: 'Dark' }
      ],
      defaultModeId: 'light',
      variableIds: []
    })
    const order = () => editor.graph.variableCollections.get('theme')?.modes.map((m) => m.modeId)

    editor.setDefaultMode('theme', 'dark')
    expect(order()).toEqual(['dark', 'light', 'dim'])
    expect(editor.graph.variableCollections.get('theme')?.defaultModeId).toBe('dark')

    editor.undo.undo()
    expect(order()).toEqual(['light', 'dim', 'dark'])
    expect(editor.graph.variableCollections.get('theme')?.defaultModeId).toBe('light')

    editor.undo.redo()
    expect(order()).toEqual(['dark', 'light', 'dim'])
  })

  test('undo restores the default mode of a collection restored by an earlier undo', () => {
    const editor = createEditor()
    editor.graph.addCollection({
      id: 'theme',
      name: 'Theme',
      modes: [
        { modeId: 'light', name: 'Light' },
        { modeId: 'dark', name: 'Dark' }
      ],
      defaultModeId: 'light',
      variableIds: []
    })
    editor.setDefaultMode('theme', 'dark')
    editor.removeCollection('theme')

    // Undoing the removal restores a copy of the collection, not the object it had before.
    editor.undo.undo()
    editor.undo.undo()

    const restored = editor.graph.variableCollections.get('theme')
    expect(restored?.defaultModeId).toBe('light')
    expect(restored?.modes.map((m) => m.modeId)).toEqual(['light', 'dark'])
  })

  test('removing a mode puts layers and pages set to it back to inheriting it, undo returns them', () => {
    const editor = createEditor()
    editor.graph.addCollection({
      id: 'theme',
      name: 'Theme',
      modes: [
        { modeId: 'light', name: 'Light' },
        { modeId: 'dark', name: 'Dark' }
      ],
      defaultModeId: 'light',
      variableIds: []
    })
    const pageId = editor.state.currentPageId
    editor.graph.updateNode(pageId, { variableModes: { theme: 'dark' } })
    const frame = editor.graph.createNode('FRAME', pageId, { variableModes: { theme: 'dark' } })
    const modesOf = (id: string) => editor.graph.getNode(id)?.variableModes
    const modeIds = () => editor.graph.variableCollections.get('theme')?.modes.map((m) => m.modeId)

    editor.removeMode('theme', 'dark')
    expect(modeIds()).toEqual(['light'])
    expect(modesOf(pageId)).toEqual({})
    expect(modesOf(frame.id)).toEqual({})

    editor.undo.undo()
    expect(modeIds()).toEqual(['light', 'dark'])
    expect(modesOf(pageId)).toEqual({ theme: 'dark' })
    expect(modesOf(frame.id)).toEqual({ theme: 'dark' })

    editor.undo.redo()
    expect(modeIds()).toEqual(['light'])
    expect(modesOf(pageId)).toEqual({})
    expect(modesOf(frame.id)).toEqual({})
  })

  test('undo of a removed mode puts an instance back on it with its override', () => {
    const editor = createEditor()
    editor.graph.addCollection({
      id: 'theme',
      name: 'Theme',
      modes: [
        { modeId: 'light', name: 'Light' },
        { modeId: 'dim', name: 'Dim' },
        { modeId: 'dark', name: 'Dark' }
      ],
      defaultModeId: 'light',
      variableIds: []
    })
    const pageId = editor.state.currentPageId
    const component = editor.graph.createNode('COMPONENT', pageId, {
      variableModes: { theme: 'dim' }
    })
    const instance = expectDefined(editor.graph.createInstance(component.id, pageId))
    editor.updateNode(instance.id, { variableModes: { theme: 'dark' } })
    const state = () => ({
      modes: editor.graph.getNode(instance.id)?.variableModes,
      overridden: hasInstanceOverride(editor.graph, instance.id, 'variableModes')
    })

    editor.removeMode('theme', 'dark')
    expect(state()).toEqual({ modes: { theme: 'dim' }, overridden: false })

    editor.undo.undo()
    expect(state()).toEqual({ modes: { theme: 'dark' }, overridden: true })

    editor.undo.redo()
    expect(state()).toEqual({ modes: { theme: 'dim' }, overridden: false })
  })

  test('undo of a removed mode puts back the claim an outer instance keeps for a nested layer', () => {
    const editor = createEditor()
    editor.graph.addCollection({
      id: 'theme',
      name: 'Theme',
      modes: [
        { modeId: 'light', name: 'Light' },
        { modeId: 'dark', name: 'Dark' }
      ],
      defaultModeId: 'light',
      variableIds: []
    })
    const pageId = editor.state.currentPageId
    const inner = editor.graph.createNode('COMPONENT', pageId)
    editor.graph.createNode('FRAME', inner.id)
    const outer = editor.graph.createNode('COMPONENT', pageId)
    expectDefined(editor.graph.createInstance(inner.id, outer.id))
    const instance = expectDefined(editor.graph.createInstance(outer.id, pageId))
    const nested = expectDefined(editor.graph.getChildren(instance.id)[0])
    const layer = expectDefined(editor.graph.getChildren(nested.id)[0])
    editor.graph.updateNode(layer.id, { variableModes: { theme: 'dark' } })
    setInstanceOverride(instance.instanceOverrides, instance.id, layer.id, 'variableModes')
    const state = () => ({
      modes: editor.graph.getNode(layer.id)?.variableModes,
      claimed: editor.graph.getNode(instance.id)?.instanceOverrides.descendants.has(layer.id)
    })

    editor.removeMode('theme', 'dark')
    expect(state()).toEqual({ modes: {}, claimed: false })

    editor.undo.undo()
    expect(state()).toEqual({ modes: { theme: 'dark' }, claimed: true })
  })

  test('undo after a redo returns layers set to the mode between the undo and the redo', () => {
    const editor = createEditor()
    editor.graph.addCollection({
      id: 'theme',
      name: 'Theme',
      modes: [
        { modeId: 'light', name: 'Light' },
        { modeId: 'dark', name: 'Dark' }
      ],
      defaultModeId: 'light',
      variableIds: []
    })
    const pageId = editor.state.currentPageId

    editor.removeMode('theme', 'dark')
    editor.undo.undo()
    const frame = editor.graph.createNode('FRAME', pageId, { variableModes: { theme: 'dark' } })
    editor.undo.redo()
    expect(editor.graph.getNode(frame.id)?.variableModes).toEqual({})
    editor.undo.undo()

    expect(editor.graph.getNode(frame.id)?.variableModes).toEqual({ theme: 'dark' })
  })

  test('undo of a script that removed a mode returns the layers it released', () => {
    const editor = createEditor()
    editor.graph.addCollection({
      id: 'theme',
      name: 'Theme',
      modes: [
        { modeId: 'light', name: 'Light' },
        { modeId: 'dark', name: 'Dark' }
      ],
      defaultModeId: 'light',
      variableIds: []
    })
    const frame = editor.graph.createNode('FRAME', editor.state.currentPageId, {
      variableModes: { theme: 'dark' }
    })
    const modesOf = () => editor.graph.getNode(frame.id)?.variableModes

    editor.recordEdit({ label: 'Script' }, () => editor.graph.removeMode('theme', 'dark'))
    expect(modesOf()).toEqual({})
    editor.undo.undo()
    expect(modesOf()).toEqual({ theme: 'dark' })
    editor.undo.redo()

    expect(modesOf()).toEqual({})
  })

  test('undoing a collection removal puts it back in its place among the others', () => {
    const editor = createEditor()
    const ids = ['Theme', 'Density', 'Theme'].map((name) => editor.graph.createCollection(name).id)
    const order = () => [...editor.graph.variableCollections.keys()]

    editor.removeCollection(ids[0])
    expect(order()).toEqual(ids.slice(1))

    editor.undo.undo()
    expect(order()).toEqual(ids)
  })
})
