import { expect, test } from 'bun:test'

import { omit } from 'es-toolkit/object'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import type { SceneNode } from '@open-pencil/scene-graph'
import {
  cloneInstanceOverrideState,
  setInstanceOverride,
  variableModeOverrideField
} from '@open-pencil/scene-graph/instances/overrides'
import { expectDefined } from '@open-pencil/test-support/assert'

import { createEditor, type Editor } from '#core/editor'

const CHIP_PROPERTY = '10:1'

function chipCard(editor: Editor) {
  const { graph } = editor
  const pageId = editor.state.currentPageId
  const sizes = graph.createCollection('Sizes')
  const small = expectDefined(sizes.modes[0], 'small mode').modeId
  const large = expectDefined(graph.createMode(sizes.id, 'Large'), 'large mode')
  const theme = graph.createCollection('Theme')
  const dark = expectDefined(graph.createMode(theme.id, 'Dark'), 'dark mode')
  const chip = (name: string, y: number, mode: string) =>
    graph.createNode('COMPONENT', pageId, { name, y, variableModes: { [sizes.id]: mode } })
  const smallChip = chip('Small chip', 0, small)
  const largeChip = chip('Large chip', 100, large)
  const card = graph.createNode('COMPONENT', pageId, {
    name: 'Card',
    x: 300,
    componentPropertyDefinitions: [
      { id: CHIP_PROPERTY, name: 'Chip', type: 'INSTANCE_SWAP', defaultValue: smallChip.id }
    ]
  })
  const placed = expectDefined(graph.createInstance(smallChip.id, card.id), 'chip in card')
  graph.updateNode(placed.id, {
    componentPropertyReferences: [{ propertyId: CHIP_PROPERTY, field: 'INSTANCE_SWAP' }]
  })
  const outer = expectDefined(graph.createInstance(card.id, pageId, { x: 600 }), 'outer card')
  const copy = expectDefined(graph.getChildren(outer.id)[0], 'chip copy')
  return {
    card: card.id,
    outer,
    copy,
    smallChip,
    largeChip,
    sizes: sizes.id,
    small,
    large,
    theme: theme.id,
    dark
  }
}

function cardWithClaimedChipMode(editor: Editor) {
  const { graph } = editor
  const card = chipCard(editor)
  const { copy, sizes, small } = card
  const claimed = cloneInstanceOverrideState(copy.instanceOverrides)
  setInstanceOverride(claimed, copy.id, copy.id, 'variableModes', { [sizes]: small })
  setInstanceOverride(claimed, copy.id, copy.id, variableModeOverrideField(sizes))
  graph.updateNode(copy.id, { variableModes: { [sizes]: small }, instanceOverrides: claimed })
  return card
}

test('swapping a chip through its property takes the new mode, and undo brings back the old', () => {
  const editor = createEditor()
  try {
    const { card, outer, copy, largeChip, sizes, small, large } = cardWithClaimedChipMode(editor)

    editor.setInstanceComponentProperty(outer.id, CHIP_PROPERTY, largeChip.id)
    editor.graph.syncInstances(card)
    expect(copy.variableModes).toEqual({ [sizes]: large })

    editor.undo.undo()
    expect(copy.variableModes).toEqual({ [sizes]: small })
    expect(copy.instanceOverrides.self.has(variableModeOverrideField(sizes))).toBe(true)
  } finally {
    editor.dispose()
  }
})

test('a mode picked on a chip survives swapping it away and back, and undo takes the pick back', () => {
  const editor = createEditor()
  try {
    const { outer, copy, smallChip, largeChip, sizes, small, large } = chipCard(editor)

    editor.updateNodeWithUndo(copy.id, { variableModes: { [sizes]: large } })
    editor.setInstanceComponentProperty(outer.id, CHIP_PROPERTY, largeChip.id)
    editor.setInstanceComponentProperty(outer.id, CHIP_PROPERTY, smallChip.id)
    expect(copy.variableModes).toEqual({ [sizes]: large })

    editor.undo.undo()
    editor.undo.undo()
    editor.undo.undo()
    expect(copy.variableModes).toEqual({ [sizes]: small })
    expect(copy.instanceOverrides.self.has(variableModeOverrideField(sizes))).toBe(false)
  } finally {
    editor.dispose()
  }
})

test('a mode a plugin picks on a chip survives swapping it away and back', () => {
  const editor = createEditor()
  try {
    const { outer, copy, smallChip, largeChip, sizes, large } = chipCard(editor)
    const figma = new FigmaAPI(editor.graph)

    expectDefined(figma.getNodeById(copy.id), 'chip proxy').setExplicitVariableModeForCollection(
      sizes,
      large
    )
    editor.setInstanceComponentProperty(outer.id, CHIP_PROPERTY, largeChip.id)
    editor.setInstanceComponentProperty(outer.id, CHIP_PROPERTY, smallChip.id)

    expect(copy.variableModes).toEqual({ [sizes]: large })
  } finally {
    editor.dispose()
  }
})

interface ModePicker {
  pick(collection: string, mode: string): void
  clear(collection: string): void
}

function editorPicker(editor: Editor, node: SceneNode): ModePicker {
  return {
    pick: (collection, mode) =>
      editor.updateNodeWithUndo(node.id, {
        variableModes: { ...node.variableModes, [collection]: mode }
      }),
    clear: (collection) =>
      editor.updateNodeWithUndo(node.id, { variableModes: omit(node.variableModes, [collection]) })
  }
}

function pluginPicker(editor: Editor, node: SceneNode): ModePicker {
  const proxy = expectDefined(new FigmaAPI(editor.graph).getNodeById(node.id), 'chip proxy')
  return {
    pick: (collection, mode) => proxy.setExplicitVariableModeForCollection(collection, mode),
    clear: (collection) => proxy.clearExplicitVariableModeForCollection(collection)
  }
}

test.each([
  ['the editor', editorPicker],
  ['a plugin', pluginPicker]
])(
  'a mode %s picks and clears again on a chip follows swaps like one never picked',
  (_by, picker) => {
    const editor = createEditor()
    try {
      const { outer, copy, smallChip, largeChip, sizes, small, large, theme, dark } =
        chipCard(editor)
      const modes = picker(editor, copy)

      modes.pick(sizes, large)
      modes.pick(theme, dark)
      modes.clear(sizes)
      editor.setInstanceComponentProperty(outer.id, CHIP_PROPERTY, largeChip.id)
      editor.setInstanceComponentProperty(outer.id, CHIP_PROPERTY, smallChip.id)

      expect(copy.variableModes).toEqual({ [sizes]: small, [theme]: dark })
      expect(copy.instanceOverrides.self.has(variableModeOverrideField(sizes))).toBe(false)
    } finally {
      editor.dispose()
    }
  }
)

function cardSetWithChips(editor: Editor) {
  const { graph } = editor
  const pageId = editor.state.currentPageId
  const sizes = graph.createCollection('Sizes')
  const small = expectDefined(sizes.modes[0], 'small mode').modeId
  const large = expectDefined(graph.createMode(sizes.id, 'Large'), 'large mode')
  const theme = graph.createCollection('Theme')
  const dark = expectDefined(graph.createMode(theme.id, 'Dark'), 'dark mode')
  const chip = (name: string, y: number, mode: string) =>
    graph.createNode('COMPONENT', pageId, { name, y, variableModes: { [sizes.id]: mode } })
  const set = graph.createNode('COMPONENT_SET', pageId, { name: 'Card', x: 300 })
  const variant = (name: string, shows: SceneNode) => {
    const card = graph.createNode('COMPONENT', set.id, { name })
    const placed = expectDefined(graph.createInstance(shows.id, card.id), 'chip in card')
    graph.updateNode(placed.id, { name: 'Chip' })
    return card
  }
  const plain = variant('State=Plain', chip('Small chip', 0, small))
  const wide = variant('State=Wide', chip('Large chip', 100, large))
  const outer = expectDefined(graph.createInstance(plain.id, pageId, { x: 600 }), 'outer card')
  const copy = expectDefined(graph.getChildren(outer.id)[0], 'chip copy')
  return { outer, wide, copy, sizes: sizes.id, large, theme: theme.id, dark }
}

test.each([
  ['the editor', editorPicker],
  ['a plugin', pluginPicker]
])('a mode %s removes on a chip follows the new layer when the outer card swaps', (_by, picker) => {
  const editor = createEditor()
  try {
    const { outer, wide, copy, sizes, large, theme, dark } = cardSetWithChips(editor)
    const modes = picker(editor, copy)

    modes.pick(theme, dark)
    modes.clear(sizes)
    editor.graph.swapInstanceComponent(outer.id, wide.id)

    expect(copy.variableModes).toEqual({ [sizes]: large, [theme]: dark })
  } finally {
    editor.dispose()
  }
})
