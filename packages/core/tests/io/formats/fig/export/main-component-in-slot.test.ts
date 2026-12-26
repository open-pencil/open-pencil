import { afterEach, describe, expect, test } from 'bun:test'

import {
  addComponentSet,
  CARD_DOCUMENTS,
  cardEditor,
  disposeCardEditors,
  fillMainSlot,
  firstPage,
  labelItem,
  layerNamed,
  layersIn,
  pageLayers,
  putPanelInItem,
  reopen,
  slotOf,
  wrapItem
} from '#core-tests/helpers/slot-card'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import { claimSlotContent, slotPropertyId, slotScope } from '@open-pencil/scene-graph/slots'
import { expectDefined } from '@open-pencil/test-support/assert'

afterEach(disposeCardEditors)

const slotOfUse = (graph: SceneGraph) => expectDefined(slotPropertyId(slotOf(graph)), 'property')

/** Makes the slot of `Use` its own, as the first edit there does. */
function claimSlot(graph: SceneGraph): void {
  const scope = slotScope(graph, slotOf(graph).id)
  if (scope.kind !== 'slot') throw new Error('expected a slot')
  claimSlotContent(graph, scope)
}

/** Saves and opens the document, checking the open one stays as it was. */
async function saveAndOpen(graph: SceneGraph): Promise<SceneGraph> {
  const state = () => structuredClone([[...graph.nodes], [...graph.instanceIndex]])
  const before = state()
  const opened = await reopen(graph)
  expect(state()).toEqual(before)
  return opened
}

const shownBy = (graph: SceneGraph, name: string, rootId?: string) =>
  graph.getMainComponent(layerNamed(graph, name, rootId).id)

// A room shared with an older build can leave a main component in a slot. `reparentNode` puts it
// there, as collaboration does.
describe.each(CARD_DOCUMENTS)('saving a main component inside an instance, %s document', (kind) => {
  test.each(['Item', 'Wrap'])(
    'puts it on the page with an instance in its place, moved in as %s',
    async (moved) => {
      const editor = await cardEditor(kind)
      if (moved === 'Wrap') wrapItem(editor)
      const { graph } = editor
      claimSlot(graph)
      graph.reparentNode(layerNamed(graph, moved).id, slotOf(graph).id)
      graph.createNode('RECTANGLE', slotOf(graph).id, { name: 'Last' })
      graph.createNode('RECTANGLE', firstPage(graph), { name: 'Top' })
      const place = graph.getAbsolutePosition(layerNamed(graph, 'Item').id)

      const opened = await reopen(await saveAndOpen(graph))
      expect(layersIn(opened, slotOf(opened).id)).toEqual([
        'RECTANGLE Default',
        ...(moved === 'Wrap' ? ['FRAME Wrap'] : []),
        'INSTANCE Item',
        'RECTANGLE Last'
      ])
      const page = ['COMPONENT Card', 'INSTANCE Use', 'COMPONENT Item', 'RECTANGLE Top']
      expect(pageLayers(opened)).toEqual(page)
      const main = expectDefined(shownBy(opened, 'Item', slotOf(opened).id), 'main')
      const instance = layerNamed(opened, 'Item', slotOf(opened).id)
      expect(main.parentId).toBe(firstPage(opened))
      expect(opened.getAbsolutePosition(main.id)).toEqual(place)
      expect(opened.getAbsolutePosition(instance.id)).toEqual(place)
    }
  )

  test('keeps the instances of it linked to it', async () => {
    const { graph } = await cardEditor(kind)
    const item = layerNamed(graph, 'Item')
    graph.createNode('RECTANGLE', item.id, { name: 'Dot', width: 5, height: 5 })
    graph.createInstance(item.id, firstPage(graph), { name: 'Item use', y: 900 })
    claimSlot(graph)
    graph.reparentNode(item.id, slotOf(graph).id)

    const opened = await saveAndOpen(graph)
    const main = expectDefined(shownBy(opened, 'Item use'), 'main')
    expect([main.type, main.parentId]).toEqual(['COMPONENT', firstPage(opened)])
    expect(layersIn(opened, layerNamed(opened, 'Item use').id)).toEqual(['RECTANGLE Dot'])
    expect(layersIn(opened, slotOf(opened).id)).toEqual([
      'RECTANGLE Default',
      'INSTANCE Item',
      'RECTANGLE Dot'
    ])
  })

  test('puts a set on the page whole, with instances of its variants in its place', async () => {
    const editor = await cardEditor(kind)
    const { graph } = editor
    const set = addComponentSet(editor)
    graph.createInstance(set.childIds[0], firstPage(graph), { name: 'On use', y: 900 })
    claimSlot(graph)
    graph.reparentNode(set.id, slotOf(graph).id)

    const opened = await saveAndOpen(graph)
    const shown = ['RECTANGLE Default', 'FRAME Set', 'INSTANCE State=On', 'INSTANCE State=Off']
    expect(layersIn(opened, slotOf(opened).id)).toEqual(shown)
    expect(pageLayers(opened)).toContain('COMPONENT_SET Set')
    const main = expectDefined(shownBy(opened, 'On use'), 'main')
    expect([main.type, main.name]).toEqual(['COMPONENT', 'State=On'])
    expect(shownBy(opened, 'State=On', slotOf(opened).id)?.id).toBe(main.id)
  })

  test('puts a frame where an instance would contain itself', async () => {
    const { graph } = await cardEditor(kind)
    const item = layerNamed(graph, 'Item')
    graph.createInstance(layerNamed(graph, 'Card').id, item.id, { name: 'Card use' })
    claimSlot(graph)
    graph.reparentNode(item.id, slotOf(graph).id)
    const opened = await saveAndOpen(graph)
    expect(layersIn(opened, slotOf(opened).id)).toEqual(['RECTANGLE Default', 'FRAME Item'])
    expect(pageLayers(opened)).toContain('COMPONENT Item')
  })

  test('takes a component inside another one along', async () => {
    const { graph } = await cardEditor(kind)
    const item = layerNamed(graph, 'Item')
    const inner = graph.createNode('COMPONENT', item.id, { name: 'Inner' })
    graph.createInstance(inner.id, firstPage(graph), { name: 'Inner use' })
    claimSlot(graph)
    graph.reparentNode(item.id, slotOf(graph).id)

    const opened = await saveAndOpen(graph)
    expect(layersIn(opened, layerNamed(opened, 'Item').id)).toEqual(['COMPONENT Inner'])
    expect(shownBy(opened, 'Inner use')?.name).toBe('Inner')
  })

  test('keeps one in a slot the instance does not own yet', async () => {
    const { graph } = await cardEditor(kind)
    const box = layerNamed(graph, 'Default', slotOf(graph).id)
    graph.updateNode(box.id, { opacity: 0.5 })
    recordInstanceOverride(graph, box.id, ['opacity'])
    graph.reparentNode(layerNamed(graph, 'Item').id, slotOf(graph).id)
    const opened = await saveAndOpen(graph)
    const shown = ['RECTANGLE Default', 'INSTANCE Item']
    expect(layersIn(opened, slotOf(opened).id)).toEqual(shown)
    expect(layerNamed(opened, 'Default', slotOf(opened).id).opacity).toBe(0.5)
  })

  test('keeps two in one slot the instance does not own yet', async () => {
    const editor = await cardEditor(kind)
    labelItem(editor)
    const { graph } = editor
    const other = graph.createNode('COMPONENT', firstPage(graph), {
      name: 'Other',
      componentPropertyDefinitions: [
        { id: 'other:on', name: 'On', type: 'BOOLEAN', defaultValue: 'true' }
      ]
    })
    graph.createNode('RECTANGLE', other.id, {
      name: 'Dot',
      componentPropertyReferences: [{ propertyId: 'other:on', field: 'VISIBLE' }]
    })
    const items = [layerNamed(graph, 'Item'), other]
    for (const item of items) {
      graph.createInstance(item.id, firstPage(graph), { name: `${item.name} use`, y: 900 })
    }
    for (const item of items) {
      graph.reparentNode(item.id, slotOf(graph).id)
    }

    const opened = await saveAndOpen(graph)
    expect(layersIn(opened, slotOf(opened).id)).toEqual([
      'RECTANGLE Default',
      'INSTANCE Item',
      'TEXT Label',
      'INSTANCE Other',
      'RECTANGLE Dot'
    ])
    for (const [name, property] of [
      ['Item', 'Label'],
      ['Other', 'On']
    ]) {
      const main = expectDefined(shownBy(opened, `${name} use`), name)
      expect([main.type, main.parentId]).toEqual(['COMPONENT', firstPage(opened)])
      expect(main.componentPropertyDefinitions.map((definition) => definition.name)).toEqual([
        property
      ])
      expect(shownBy(opened, name, slotOf(opened).id)?.id).toBe(main.id)
    }
  })

  test('takes one out of an instance inside another one', async () => {
    const editor = await cardEditor(kind)
    putPanelInItem(editor)
    const { graph } = editor
    const item = layerNamed(graph, 'Item')
    const page = firstPage(graph)
    const panelSlot = slotOf(graph, 'Panel use')
    const deep = graph.createNode('COMPONENT', page, { name: 'Deep', width: 5, height: 5 })
    graph.createInstance(deep.id, page, { name: 'Deep use', y: 900 })
    graph.createInstance(item.id, page, { name: 'Item use', y: 1000 })
    graph.reparentNode(deep.id, panelSlot.id)
    graph.reparentNode(item.id, slotOf(graph).id)
    editor.flushComponentSync()

    const opened = await reopen(await saveAndOpen(graph))
    const mains = pageLayers(opened).filter((name) => name.startsWith('COMPONENT'))
    expect(mains.toSorted()).toEqual([
      'COMPONENT Card',
      'COMPONENT Deep',
      'COMPONENT Item',
      'COMPONENT Panel'
    ])
    const shown = ['INSTANCE Panel use', 'FRAME Panel slot', 'RECTANGLE Base', 'INSTANCE Deep']
    expect(layersIn(opened, layerNamed(opened, 'Item').id)).toEqual(shown)
    expect(layersIn(opened, slotOf(opened).id)).toEqual([
      'RECTANGLE Default',
      'INSTANCE Item',
      ...shown
    ])
    expect(layersIn(opened, layerNamed(opened, 'Item use').id)).toEqual(shown)
    const main = expectDefined(shownBy(opened, 'Deep use'), 'main')
    expect([main.type, main.parentId]).toEqual(['COMPONENT', firstPage(opened)])
    expect(shownBy(opened, 'Deep', slotOf(opened).id)?.id).toBe(main.id)
  })

  test('keeps one an instance on a page not loaded yet uses', async () => {
    const { graph } = await cardEditor(kind)
    const second = graph.addPage('Second')
    graph.createInstance(layerNamed(graph, 'Item').id, second.id, { name: 'Item use' })
    const saved = await exportFigFile(graph)
    const lazy = await parseFigFile(saved.slice().buffer, { populate: 'first-page' })
    expect(lazy.getChildren(lazy.getPages()[1].id)).toEqual([])
    claimSlot(lazy)
    lazy.reparentNode(layerNamed(lazy, 'Item').id, slotOf(lazy).id)

    const bytes = await exportFigFile(lazy)
    const opened = await parseFigFile(bytes.slice().buffer, { populate: 'all' })
    expect(layersIn(opened, slotOf(opened).id)).toEqual(['RECTANGLE Default', 'INSTANCE Item'])
    const [use] = opened.getChildren(opened.getPages()[1].id)
    expect(opened.getMainComponent(use.id)?.name).toBe('Item')
  })

  test('writes one in the locked part beside the instance', async () => {
    const { graph } = await cardEditor(kind)
    graph.reparentNode(layerNamed(graph, 'Item').id, layerNamed(graph, 'Use').id)
    const opened = await saveAndOpen(graph)
    expect(layerNamed(opened, 'Item').type).toBe('COMPONENT')
    expect(layerNamed(opened, 'Item').parentId).toBe(firstPage(opened))
  })

  test('writes an instance for a copy an older build left a component', async () => {
    const editor = await cardEditor(kind)
    fillMainSlot(editor)
    const { graph } = editor
    const use = layerNamed(graph, 'Use')
    graph.updateNode(use.id, { componentPropertyAssignments: { [slotOfUse(graph)]: '' } })
    const opened = await saveAndOpen(graph)
    const shown = ['RECTANGLE Default', 'FRAME Wrap', 'INSTANCE Item']
    expect(layersIn(opened, slotOf(opened).id)).toEqual(shown)
    expect(pageLayers(opened)).toEqual(['COMPONENT Card', 'INSTANCE Use', 'COMPONENT Item'])
  })
})
