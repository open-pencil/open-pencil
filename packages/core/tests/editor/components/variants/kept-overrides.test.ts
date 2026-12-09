import { expect, test } from 'bun:test'

import type { SceneNode } from '@open-pencil/scene-graph'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import { expectDefined } from '@open-pencil/test-support/assert'

import { createEditor } from '#core/editor'

/**
 * A Badge set whose Large variant draws an Extra layer Small lacks, and a Chip set whose State=A
 * holds a Large Badge and whose State=B holds a Large Badge and a Small one named Other.
 */
function chips() {
  const editor = createEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const set = (name: string, property: string, values: string[]) =>
    graph.createNode('COMPONENT_SET', page, {
      name,
      componentPropertyDefinitions: [
        { id: `prop:${property}`, name: property, type: 'VARIANT', defaultValue: values[0] }
      ]
    })
  const variant = (setId: string, property: string, value: string) =>
    graph.createNode('COMPONENT', setId, {
      name: `${property}=${value}`,
      componentPropertyValues: { [property]: value }
    })
  const badges = set('Badge', 'Size', ['Small', 'Large'])
  const small = variant(badges.id, 'Size', 'Small')
  graph.createNode('RECTANGLE', small.id, { name: 'Icon' })
  const large = variant(badges.id, 'Size', 'Large')
  graph.createNode('RECTANGLE', large.id, { name: 'Icon' })
  graph.createNode('RECTANGLE', large.id, { name: 'Extra' })
  const states = set('Chip', 'State', ['A', 'B'])
  const a = variant(states.id, 'State', 'A')
  const held = expectDefined(graph.createInstance(large.id, a.id, { name: 'Badge' }))
  const b = variant(states.id, 'State', 'B')
  graph.createInstance(large.id, b.id, { name: 'Badge' })
  graph.createInstance(small.id, b.id, { name: 'Other' })
  const chip = expectDefined(graph.createInstance(a.id, page))
  return { editor, graph, chip, held }
}

const extraOf = (graph: ReturnType<typeof chips>['graph'], badge: SceneNode) =>
  graph.getChildren(badge.id).find((node) => node.name === 'Extra')?.opacity

test('what a switch kept for a nested instance stays its own when another takes its id', () => {
  const { editor, graph, chip, held } = chips()
  const first = expectDefined(graph.getChildren(chip.id)[0])
  const firstId = first.id
  const extra = expectDefined(graph.getChildren(first.id).find((node) => node.name === 'Extra'))
  graph.updateNode(extra.id, { opacity: 0.3 })
  recordInstanceOverride(graph, extra.id, ['opacity'])

  // The first Badge parks its Extra override, then leaves its id with the outer switch.
  editor.switchInstanceVariant(firstId, 'Size', 'Small')
  editor.switchInstanceVariant(chip.id, 'State', 'B')
  // The other Badge takes that id when A's layer is renamed after it.
  editor.updateNodeWithUndo(held.id, { name: 'Other' })
  editor.switchInstanceVariant(chip.id, 'State', 'A')
  const second = expectDefined(graph.getNode(firstId))
  expect(second.name).toBe('Other')
  // Its own switches find nothing the first Badge kept, and leave that alone.
  editor.switchInstanceVariant(firstId, 'Size', 'Small')
  editor.switchInstanceVariant(firstId, 'Size', 'Large')
  expect(extraOf(graph, expectDefined(graph.getNode(firstId)))).toBe(1)

  // Undone back to before the outer switch, the first Badge finds what it kept.
  for (let step = 0; step < 5; step++) editor.undoAction()
  expect(graph.getNode(firstId)?.name).toBe('Badge')
  expect(extraOf(graph, expectDefined(graph.getNode(firstId)))).toBeUndefined()
  editor.switchInstanceVariant(firstId, 'Size', 'Large')
  expect(extraOf(graph, expectDefined(graph.getNode(firstId)))).toBe(0.3)
})

test('undo moves back what its own renamed instance kept, wherever renames outside it took it', () => {
  const { editor, graph, chip, held } = chips()
  const firstId = expectDefined(graph.getChildren(chip.id)[0]).id
  const extra = expectDefined(graph.getChildren(firstId).find((node) => node.name === 'Extra'))
  graph.updateNode(extra.id, { opacity: 0.3 })
  recordInstanceOverride(graph, extra.id, ['opacity'])
  editor.switchInstanceVariant(firstId, 'Size', 'Small')
  const page = editor.state.currentPageId
  const other = expectDefined(graph.createInstance(expectDefined(held.componentId), page))

  editor.recordEdit({ label: 'Rename' }, () => graph.renameNodes(new Map([[firstId, 'renamed']])))
  // Outside the edit, the Badge moves on and another instance takes the id the edit gave it.
  graph.runOutsideEdits(() => {
    graph.renameNodes(new Map([['renamed', 'moved']]))
    graph.renameNodes(new Map([[other.id, 'renamed']]))
  })
  editor.undoAction()

  editor.switchInstanceVariant(firstId, 'Size', 'Large')
  expect(extraOf(graph, expectDefined(graph.getNode(firstId)))).toBe(0.3)
})
