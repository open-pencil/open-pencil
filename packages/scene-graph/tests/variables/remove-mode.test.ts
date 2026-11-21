import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { hasInstanceOverride, recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import {
  setInstanceOverride,
  variableModeOverrideField
} from '@open-pencil/scene-graph/instances/overrides'
import { expectDefined } from '@open-pencil/test-support/assert'

function themedGraph(modeIds: string[]) {
  const graph = new SceneGraph()
  graph.addCollection({
    id: 'theme',
    name: 'Theme',
    modes: modeIds.map((modeId) => ({ modeId, name: modeId })),
    defaultModeId: modeIds[0],
    variableIds: []
  })
  graph.addCollection({
    id: 'density',
    name: 'Density',
    modes: [
      { modeId: 'compact', name: 'Compact' },
      { modeId: 'roomy', name: 'Roomy' }
    ],
    defaultModeId: 'compact',
    variableIds: []
  })
  graph.addVariable({
    id: 'surface',
    name: 'surface',
    type: 'FLOAT',
    collectionId: 'theme',
    valuesByMode: Object.fromEntries(modeIds.map((modeId, index) => [modeId, index])),
    description: '',
    hiddenFromPublishing: false
  })
  return graph
}

describe('removeMode', () => {
  test('layers and pages set to the removed mode go back to inheriting it', () => {
    const graph = themedGraph(['light', 'dark'])
    const page = graph.addPage('Page')
    graph.updateNode(page.id, { variableModes: { theme: 'dark' } })
    const frame = graph.createNode('FRAME', page.id, {
      variableModes: { theme: 'dark', density: 'roomy' }
    })

    graph.removeMode('theme', 'dark')

    expect(graph.getNode(page.id)?.variableModes).toEqual({})
    expect(graph.getNode(frame.id)?.variableModes).toEqual({ density: 'roomy' })
    expect(graph.getNodeVariableModeId(frame.id, 'theme')).toBe('light')
  })

  test('layers set to another mode of the collection keep it', () => {
    const graph = themedGraph(['light', 'dim', 'dark'])
    const page = graph.addPage('Page')
    const dim = graph.createNode('FRAME', page.id, { variableModes: { theme: 'dim' } })
    const dark = graph.createNode('FRAME', dim.id, { variableModes: { theme: 'dark' } })

    graph.removeMode('theme', 'dark')

    expect(graph.getNode(dim.id)?.variableModes).toEqual({ theme: 'dim' })
    expect(graph.getNode(dark.id)?.variableModes).toEqual({})
    expect(graph.getNodeVariableModeId(dark.id, 'theme')).toBe('dim')
    expect(graph.resolveNumberVariableForNode(dark.id, 'surface')).toBe(1)
  })

  test('another collection holding a mode with the same id keeps its assignments', () => {
    const graph = themedGraph(['light', 'compact'])
    const page = graph.addPage('Page')
    const frame = graph.createNode('FRAME', page.id, {
      variableModes: { theme: 'compact', density: 'compact' }
    })

    graph.removeMode('theme', 'compact')

    expect(graph.getNode(frame.id)?.variableModes).toEqual({ density: 'compact' })
  })

  test('the last mode of a collection is kept, and so are the layers set to it', () => {
    const graph = themedGraph(['light'])
    const page = graph.addPage('Page')
    const frame = graph.createNode('FRAME', page.id, { variableModes: { theme: 'light' } })

    graph.removeMode('theme', 'light')

    expect(graph.variableCollections.get('theme')?.modes.map((mode) => mode.modeId)).toEqual([
      'light'
    ])
    expect(graph.getNode(frame.id)?.variableModes).toEqual({ theme: 'light' })
  })

  test('an instance set to the removed mode goes back to its component mode and follows it again', () => {
    const graph = themedGraph(['light', 'dim', 'dark'])
    const page = graph.addPage('Page')
    const component = graph.createNode('COMPONENT', page.id, { variableModes: { theme: 'dim' } })
    const instance = expectDefined(graph.createInstance(component.id, page.id))
    graph.updateNode(instance.id, { variableModes: { theme: 'dark' } })
    recordInstanceOverride(graph, instance.id, ['variableModes'])

    graph.removeMode('theme', 'dark')

    expect(graph.getNode(instance.id)?.variableModes).toEqual({ theme: 'dim' })
    expect(hasInstanceOverride(graph, instance.id, 'variableModes')).toBe(false)
    graph.updateNode(component.id, { variableModes: { theme: 'light' } })
    graph.syncInstances(component.id)
    expect(graph.getNode(instance.id)?.variableModes).toEqual({ theme: 'light' })
  })

  test('a layer inside an instance set to the removed mode goes back to its component layer mode', () => {
    const graph = themedGraph(['light', 'dim', 'dark'])
    const page = graph.addPage('Page')
    const component = graph.createNode('COMPONENT', page.id)
    graph.createNode('FRAME', component.id, { variableModes: { theme: 'dim' } })
    const instance = expectDefined(graph.createInstance(component.id, page.id))
    const copy = expectDefined(graph.getChildren(instance.id)[0])
    graph.updateNode(copy.id, { variableModes: { theme: 'dark', density: 'roomy' } })
    recordInstanceOverride(graph, copy.id, ['variableModes'])

    graph.removeMode('theme', 'dark')

    expect(graph.getNode(copy.id)?.variableModes).toEqual({ theme: 'dim', density: 'roomy' })
    expect(hasInstanceOverride(graph, copy.id, 'variableModes')).toBe(true)
  })

  test('an instance claim of the removed mode for one collection is dropped', () => {
    const graph = themedGraph(['light', 'dim', 'dark'])
    const page = graph.addPage('Page')
    const component = graph.createNode('COMPONENT', page.id, { variableModes: { theme: 'dim' } })
    const instance = expectDefined(graph.createInstance(component.id, page.id))
    const claim = variableModeOverrideField('theme')
    graph.updateNode(instance.id, { variableModes: { theme: 'dark' } })
    setInstanceOverride(instance.instanceOverrides, instance.id, instance.id, claim)

    graph.removeMode('theme', 'dark')

    expect(graph.getNode(instance.id)?.variableModes).toEqual({ theme: 'dim' })
    expect(hasInstanceOverride(graph, instance.id, claim)).toBe(false)
  })

  test('a claim of a nested layer kept on the outer instance is dropped, so the layer follows its component', () => {
    const graph = themedGraph(['light', 'dim', 'dark'])
    const page = graph.addPage('Page')
    const inner = graph.createNode('COMPONENT', page.id)
    const innerLayer = graph.createNode('FRAME', inner.id, { variableModes: { theme: 'dim' } })
    const outer = graph.createNode('COMPONENT', page.id)
    expectDefined(graph.createInstance(inner.id, outer.id))
    const instance = expectDefined(graph.createInstance(outer.id, page.id))
    const nested = expectDefined(graph.getChildren(instance.id)[0])
    const layer = expectDefined(graph.getChildren(nested.id)[0])
    graph.updateNode(layer.id, { variableModes: { theme: 'dark' } })
    for (const field of ['variableModes', variableModeOverrideField('theme')]) {
      setInstanceOverride(instance.instanceOverrides, instance.id, layer.id, field)
    }

    graph.removeMode('theme', 'dark')

    expect(graph.getNode(layer.id)?.variableModes).toEqual({ theme: 'dim' })
    expect(graph.getNode(instance.id)?.instanceOverrides.descendants.has(layer.id)).toBe(false)
    graph.updateNode(innerLayer.id, { variableModes: { theme: 'light' } })
    graph.syncInstances(inner.id)
    graph.syncInstances(outer.id)
    expect(graph.getNode(layer.id)?.variableModes).toEqual({ theme: 'light' })
  })
})
