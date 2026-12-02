import { expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import {
  hasLayerOverride,
  instanceLayerId,
  recordInstanceOverride
} from '@open-pencil/scene-graph/instances'
import { expectDefined } from '@open-pencil/test-support/assert'

test('a nested instance copied without its instance keeps what that instance overrode in it', async () => {
  const editor = createEditor()
  const { graph } = editor
  const page = graph.getPages()[0].id
  const badge = graph.createNode('COMPONENT', page, { name: 'Badge' })
  const dot = graph.createNode('ELLIPSE', badge.id, { name: 'Dot', opacity: 1 })
  const card = graph.createNode('COMPONENT', page, { name: 'Card', x: 200 })
  const nested = expectDefined(graph.createInstance(badge.id, card.id, { name: 'Badge' }))
  const instance = expectDefined(graph.createInstance(card.id, page, { y: 200 }))
  const copyId = instanceLayerId(instance.id, [nested.id])
  const dotCopy = expectDefined(graph.getNode(instanceLayerId(instance.id, [nested.id, dot.id])))
  graph.updateNode(dotCopy.id, { opacity: 0.4 })
  recordInstanceOverride(graph, dotCopy.id, ['opacity'])

  editor.select([copyId])
  const { snapshot } = await editor.prepareCopy()
  editor.select([page])
  await editor.pasteSnapshot(expectDefined(snapshot, 'snapshot'))
  const pasted = expectDefined(graph.getNode(expectDefined([...editor.state.selectedIds][0])))
  graph.updateNode(dot.id, { opacity: 0.8 })
  graph.syncInstances(badge.id)

  const pastedDot = expectDefined(graph.getChildren(pasted.id)[0])
  expect(pastedDot.id).toBe(instanceLayerId(pasted.id, [dot.id]))
  expect(pastedDot.opacity).toBe(0.4)
  expect(hasLayerOverride(graph, pastedDot, 'opacity')).toBe(true)
})
