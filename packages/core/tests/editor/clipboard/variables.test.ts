import { expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import { symbolOverridesOf } from '@open-pencil/fig/instance-overrides'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import {
  bindingOverrideField,
  setInstanceOverride,
  variableModeOverrideField
} from '@open-pencil/scene-graph/instances/overrides'
import { expectDefined } from '@open-pencil/test-support/assert'

import { remapClipboardVariableBindings } from '#core/editor/clipboard/variables'

test('a pasted instance override follows the collections and variables the paste copied', () => {
  const graph = new SceneGraph()
  const instance = graph.createNode('INSTANCE', graph.getPages()[0].id, { name: 'Outer' })
  const state = instance.instanceOverrides
  setInstanceOverride(state, instance.id, 'nested', variableModeOverrideField('sizes'))
  setInstanceOverride(state, instance.id, 'nested', variableModeOverrideField('themes'))
  setInstanceOverride(state, instance.id, 'nested', bindingOverrideField('width'), 'gap')
  setInstanceOverride(state, instance.id, instance.id, 'name', 'Card')

  remapClipboardVariableBindings(
    instance,
    new Map([['gap', 'pasted-gap']]),
    new Map([['sizes', 'pasted-sizes']])
  )

  expect(instance.instanceOverrides.self).toEqual(new Map([['name', 'Card']]))
  expect(instance.instanceOverrides.descendants).toEqual(
    new Map([
      [
        'nested',
        new Map<string, unknown>([
          [variableModeOverrideField('pasted-sizes'), true],
          [variableModeOverrideField('themes'), true],
          [bindingOverrideField('width'), 'pasted-gap']
        ])
      ]
    ])
  )
})

function pinnedNestedMode() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const sizes = graph.createCollection('Sizes')
  const wide = expectDefined(graph.createMode(sizes.id, 'Wide'))
  const width = graph.createVariable('Width', 'FLOAT', sizes.id, 64)
  const leaf = graph.createNode('COMPONENT', page, {
    name: 'Leaf',
    variableModes: { [sizes.id]: wide }
  })
  graph.bindVariable(leaf.id, 'width', width.id)
  const card = graph.createNode('COMPONENT', page, { name: 'Card' })
  graph.createInstance(leaf.id, card.id, { name: 'Nested' })
  const outer = expectDefined(graph.createInstance(card.id, page, { name: 'Outer' }))
  const nested = expectDefined(graph.getChildren(outer.id)[0])
  for (const field of ['variableModes', variableModeOverrideField(sizes.id)]) {
    setInstanceOverride(outer.instanceOverrides, outer.id, nested.id, field)
  }
  return { graph, outer }
}

test('a mode a pasted instance pins on a nested layer follows its collection into another file', async () => {
  await initCodec()
  const { graph, outer } = pinnedNestedMode()
  const editor = createEditor({ graph })
  editor.select([outer.id])
  const copy = await editor.prepareCopy()
  const target = new SceneGraph()

  await createEditor({ graph: target }).pasteSnapshot(expectDefined(copy.snapshot))

  const records = parseFigBuffer((await exportFigFile(target)).slice().buffer).nodeChanges
  const outerRecord = expectDefined(records.find((node) => node.name === 'Outer'))
  const sizes = expectDefined(records.find((node) => node.type === 'VARIABLE_SET'))
  const wide = sizes.variableSetModes?.find((mode) => mode.name === 'Wide')
  const modeMaps = symbolOverridesOf(outerRecord).flatMap(
    (override) => override.variableModeBySetMap ?? []
  )
  expect(modeMaps).toEqual([
    { entries: [{ variableSetID: { guid: sizes.guid }, variableModeID: wide?.id }] }
  ])
})

test('a variable a pasted instance binds on a nested layer follows the paste into another file', async () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const sizes = graph.createCollection('Sizes')
  const width = graph.createVariable('Width', 'FLOAT', sizes.id, 64)
  const leaf = graph.createNode('COMPONENT', page, { name: 'Leaf' })
  const card = graph.createNode('COMPONENT', page, { name: 'Card' })
  graph.createInstance(leaf.id, card.id, { name: 'Nested' })
  const outer = expectDefined(graph.createInstance(card.id, page, { name: 'Outer' }))
  const nested = expectDefined(graph.getChildren(outer.id)[0])
  setInstanceOverride(
    outer.instanceOverrides,
    outer.id,
    nested.id,
    bindingOverrideField('width'),
    width.id
  )
  const editor = createEditor({ graph })
  editor.select([outer.id])
  const copy = await editor.prepareCopy()
  const target = new SceneGraph()

  await createEditor({ graph: target }).pasteSnapshot(expectDefined(copy.snapshot))

  const pastedWidth = expectDefined([...target.variables.values()].find((v) => v.name === 'Width'))
  const pastedOuter = expectDefined([...target.getAllNodes()].find((node) => node.name === 'Outer'))
  const pastedNested = expectDefined(target.getChildren(pastedOuter.id)[0])
  const binding = pastedOuter.instanceOverrides.descendants
    .get(pastedNested.id)
    ?.get(bindingOverrideField('width'))
  expect(pastedWidth.id).not.toBe(width.id)
  expect(binding).toBe(pastedWidth.id)
})

test('a layer copied on a mode removed before the paste follows its collection default', async () => {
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
  editor.select([frame.id])
  const { snapshot } = await editor.prepareCopy()

  editor.removeMode('theme', 'dark')
  await editor.pasteSnapshot(expectDefined(snapshot))

  const [pasted] = editor.state.selectedIds
  expect(editor.graph.getNode(pasted)?.variableModes).toEqual({})
})
