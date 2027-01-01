import { afterEach, expect, test } from 'bun:test'

import { createEditor, type Editor } from '@open-pencil/core'
import {
  hasLayerOverride,
  instanceLayerId,
  recordInstanceOverride
} from '@open-pencil/scene-graph/instances'
import { expectDefined } from '@open-pencil/test-support/assert'

import { captureClipboardSnapshot } from '#core/editor/clipboard/snapshot'

const editors: Editor[] = []

afterEach(() => {
  for (const editor of editors.splice(0)) {
    editor.dispose()
  }
})

function openEditor(): Editor {
  const editor = createEditor()
  editors.push(editor)
  return editor
}

test('a nested instance copied without its instance keeps what that instance overrode in it', async () => {
  const editor = openEditor()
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

test('a nested instance copied without its instance keeps those overrides in the Figma clipboard', async () => {
  const editor = openEditor()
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
  const { html, snapshot } = await editor.prepareCopy()
  editor.select([page])
  await editor.pasteFromHTML(html)
  const pasted = expectDefined(graph.getNode(expectDefined([...editor.state.selectedIds][0])))

  const pastedDot = expectDefined(graph.getChildren(pasted.id)[0])
  expect(pasted.type).toBe('INSTANCE')
  expect(pastedDot.opacity).toBeCloseTo(0.4)
  expect(hasLayerOverride(graph, pastedDot, 'opacity')).toBe(true)
  // Paste from the snapshot still finds the layers under the ids they were copied with.
  expect(expectDefined(snapshot).nodes[0].id).toBe(copyId)
})

test('an instance pasted before the component it shows names the pasted component', async () => {
  const editor = openEditor()
  const { graph } = editor
  const page = graph.getPages()[0].id
  const outer = graph.createNode('COMPONENT', page, { name: 'Outer' })
  const part = graph.createNode('COMPONENT', outer.id, { name: 'Part' })
  graph.createNode('RECTANGLE', part.id, { name: 'Fill' })
  const holder = expectDefined(graph.createInstance(outer.id, page, { x: 200 }))
  const copiedPart = expectDefined(graph.getNode(instanceLayerId(holder.id, [part.id])))
  const shown = expectDefined(graph.createInstance(copiedPart.id, page, { y: 200 }))

  editor.select([shown.id, holder.id])
  const { snapshot } = await editor.prepareCopy()
  editor.select([page])
  await editor.pasteSnapshot(expectDefined(snapshot, 'snapshot'))
  const pasted = [...editor.state.selectedIds].map((id) => expectDefined(graph.getNode(id)))
  const pastedShown = expectDefined(pasted.find((node) => node.componentId !== outer.id))
  const pastedHolder = expectDefined(pasted.find((node) => node.componentId === outer.id))

  expect(pastedShown.componentId).toBe(instanceLayerId(pastedHolder.id, [part.id]))
})

test('a nested instance copied without its instance writes instances of the components inside it', async () => {
  const editor = openEditor()
  const { graph } = editor
  const page = graph.getPages()[0].id
  const badge = graph.createNode('COMPONENT', page, { name: 'Badge' })
  const part = graph.createNode('COMPONENT', badge.id, { name: 'Part' })
  const shown = expectDefined(graph.createInstance(part.id, badge.id, { name: 'Shown' }))
  const card = graph.createNode('COMPONENT', page, { name: 'Card', x: 200 })
  const nested = expectDefined(graph.createInstance(badge.id, card.id, { name: 'Badge' }))
  const instance = expectDefined(graph.createInstance(card.id, page, { y: 200 }))
  // The copy of `Shown` swapped to the copy of `Part` beside it, which the clipboard renames.
  graph.swapInstanceComponent(
    instanceLayerId(instance.id, [nested.id, shown.id]),
    instanceLayerId(instance.id, [nested.id, part.id])
  )

  editor.select([instanceLayerId(instance.id, [nested.id])])
  const { html } = await editor.prepareCopy()

  expect(html).toContain('data-metadata')
})

test('an instance copied beside a nested instance names the component copied inside it', async () => {
  const editor = openEditor()
  const { graph } = editor
  const page = graph.getPages()[0].id
  const badge = graph.createNode('COMPONENT', page, { name: 'Badge' })
  const part = graph.createNode('COMPONENT', badge.id, { name: 'Part' })
  const card = graph.createNode('COMPONENT', page, { name: 'Card', x: 200 })
  const nested = expectDefined(graph.createInstance(badge.id, card.id, { name: 'Badge' }))
  const instance = expectDefined(graph.createInstance(card.id, page, { y: 200 }))
  // The clipboard renames the copy of `Part`, but not the instance on the page that shows it.
  const partCopyId = instanceLayerId(instance.id, [nested.id, part.id])
  const shown = expectDefined(graph.createInstance(partCopyId, page, { y: 400 }))

  editor.select([instanceLayerId(instance.id, [nested.id]), shown.id])
  const { html, snapshot } = await editor.prepareCopy()

  expect(html).toContain('data-metadata')
  expect(expectDefined(snapshot).nodes.map((node) => node.componentId)).toEqual([
    badge.id,
    partCopyId
  ])
})

test('an instance copied with a layer of its component keeps what it changed on that layer', async () => {
  const editor = openEditor()
  const { graph } = editor
  const page = graph.getPages()[0].id
  const badge = graph.createNode('COMPONENT', page, { name: 'Badge' })
  const label = graph.createNode('TEXT', badge.id, { name: 'Label', text: 'Hi' })
  const card = graph.createNode('COMPONENT', page, { name: 'Card', x: 200 })
  const nested = expectDefined(graph.createInstance(badge.id, card.id, { name: 'Badge use' }))
  const use = expectDefined(graph.createInstance(card.id, page, { name: 'Use', y: 200 }))
  const labelIn = (id: string) => instanceLayerId(id, [nested.id, label.id])
  editor.updateNodeWithUndo(labelIn(use.id), { text: 'Own' })

  editor.select([use.id, nested.id, label.id])
  const { snapshot } = await editor.prepareCopy()
  editor.select([page])
  await editor.pasteSnapshot(expectDefined(snapshot, 'snapshot'))
  const pasted = [...editor.state.selectedIds].find((id) => graph.getNode(id)?.name === 'Use')
  const pastedLabel = labelIn(expectDefined(pasted))
  expect(graph.getNode(pastedLabel)?.text).toBe('Own')
  graph.syncInstances(badge.id)
  graph.syncInstances(card.id)
  expect(graph.getNode(pastedLabel)?.text).toBe('Own')
})

test('an unrelated layer with the id of a component missing from both documents is not taken for it', async () => {
  const source = openEditor().graph
  const page = source.getPages()[0].id
  const [leaf, middle, card] = ['Leaf', 'Middle', 'Card'].map((name) =>
    source.createNode('COMPONENT', page, { name })
  )
  source.createNode('TEXT', leaf.id, { name: 'Label', text: 'Hi' })
  expectDefined(source.createInstance(leaf.id, middle.id, { name: 'Leaf use' }))
  expectDefined(source.createInstance(middle.id, card.id))
  const use = expectDefined(source.createInstance(card.id, page))
  source.deleteNode(middle.id)
  const snapshot = captureClipboardSnapshot(source, [use])

  const editor = openEditor()
  const { graph } = editor
  graph.createNodeWithId(middle.id, 'FRAME', graph.getPages()[0].id, { name: 'Unrelated' })
  await editor.pasteSnapshot(snapshot)
  const [pastedId] = editor.state.selectedIds
  const pastedLeafUse = expectDefined(
    graph.flattenTree(pastedId).find(({ node }) => node.name === 'Leaf use')
  )
  expect(graph.getNode(expectDefined(pastedLeafUse.node.componentId))?.name).toBe('Leaf')
})
