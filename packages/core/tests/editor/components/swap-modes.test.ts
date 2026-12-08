import { expect, test } from 'bun:test'

import {
  cloneInstanceOverrideState,
  setInstanceOverride,
  variableModeOverrideField
} from '@open-pencil/scene-graph/instances/overrides'
import { expectDefined } from '@open-pencil/test-support/assert'

import { createEditor, type Editor } from '#core/editor'

const CHIP_PROPERTY = '10:1'

function cardWithClaimedChipMode(editor: Editor) {
  const { graph } = editor
  const pageId = editor.state.currentPageId
  const sizes = graph.createCollection('Sizes')
  const small = expectDefined(sizes.modes[0], 'small mode').modeId
  const large = expectDefined(graph.createMode(sizes.id, 'Large'), 'large mode')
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
  const claimed = cloneInstanceOverrideState(copy.instanceOverrides)
  setInstanceOverride(claimed, copy.id, copy.id, 'variableModes', { [sizes.id]: small })
  setInstanceOverride(claimed, copy.id, copy.id, variableModeOverrideField(sizes.id))
  graph.updateNode(copy.id, { variableModes: { [sizes.id]: small }, instanceOverrides: claimed })
  return { outer, copy, largeChip, sizes: sizes.id, small, large }
}

test('swapping a chip through its property takes the new mode, and undo brings back the old', () => {
  const editor = createEditor()
  try {
    const { outer, copy, largeChip, sizes, small, large } = cardWithClaimedChipMode(editor)

    editor.setInstanceComponentProperty(outer.id, CHIP_PROPERTY, largeChip.id)
    expect(copy.variableModes).toEqual({ [sizes]: large })

    editor.undo.undo()
    expect(copy.variableModes).toEqual({ [sizes]: small })
    expect(copy.instanceOverrides.self.has(variableModeOverrideField(sizes))).toBe(true)
  } finally {
    editor.dispose()
  }
})
