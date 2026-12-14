import { expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { readBehaviour, withBehaviour } from '@open-pencil/scene-graph/behaviours'
import {
  bindingOverrideField,
  variableModeOverrideField
} from '@open-pencil/scene-graph/instances/overrides'
import {
  layerVariableIds,
  prepareNodeTransfer,
  type NodeTransferReferences
} from '@open-pencil/scene-graph/transfer'

const references = (): NodeTransferReferences => ({
  nodes: new Map([['component', 'new-component']]),
  variables: new Map([['token', 'new-token']]),
  collections: new Map([['set', 'new-set']]),
  modes: new Map([['mode', 'new-mode']]),
  styles: new Map([['style', 'new-style']]),
  properties: new Map([
    ['swap', 'new-swap'],
    ['text', 'new-text']
  ]),
  propertyTypes: new Map([
    ['swap', 'INSTANCE_SWAP'],
    ['text', 'TEXT']
  ])
})

test('node preparation remaps typed runtime references but preserves source identities and text', () => {
  const graph = new SceneGraph()
  const node = graph.createNode('INSTANCE', graph.getPages()[0].id, {
    componentId: 'component',
    text: 'component',
    fillStyleId: 'style',
    boundVariables: { paddingLeft: 'token' },
    variableModes: { set: 'mode' },
    componentPropertyAssignments: { swap: 'component', text: 'component' },
    componentPropertyDefinitions: [
      { id: 'swap', name: 'Swap', type: 'INSTANCE_SWAP', defaultValue: 'component' }
    ]
  })
  node.source.id = 'component'
  const before = structuredClone(node)
  const result = prepareNodeTransfer(node, references())
  expect(result.componentId).toBe('new-component')
  expect(result.text).toBe('component')
  expect(result.source?.id).toBe('component')
  expect(result.fillStyleId).toBe('new-style')
  expect(result.boundVariables).toEqual({ paddingLeft: 'new-token' })
  expect(result.variableModes).toEqual({ 'new-set': 'new-mode' })
  expect(result.componentPropertyAssignments).toEqual({
    'new-swap': 'new-component',
    'new-text': 'component'
  })
  expect(result.componentPropertyDefinitions?.[0].defaultValue).toBe('new-component')
  expect(node).toEqual(before)
  expect(result.source).not.toBe(node.source)
})

test('text assignments transfer both their property and variable, without changing the source', () => {
  const graph = new SceneGraph()
  const alias = {
    variableId: 'token',
    assetRef: { key: 'library', version: 'v1' },
    fallback: 'literal' as const
  }
  const instance = graph.createNode('INSTANCE', graph.getPages()[0].id, {
    componentPropertyAssignments: { text: '' },
    componentPropertyTextAliases: { text: alias }
  })
  expect(layerVariableIds(instance)).toContain('token')
  const copy = prepareNodeTransfer(instance, references())
  expect(copy.componentPropertyTextAliases).toEqual({
    'new-text': { ...alias, variableId: 'new-token' }
  })
  expect(copy.componentPropertyTextAliases?.['new-text'].assetRef).not.toBe(alias.assetRef)
  expect(instance.componentPropertyTextAliases.text.variableId).toBe('token')
})

test('releasing a text variable distinguishes an implicit fallback from an explicit blank', () => {
  const graph = new SceneGraph()
  for (const fallback of [undefined, 'literal'] as const) {
    const node = graph.createNode('INSTANCE', graph.getPages()[0].id, {
      componentPropertyAssignments: { text: '' },
      componentPropertyTextAliases: { text: { variableId: 'gone', fallback } }
    })
    const copy = prepareNodeTransfer(node, references(), { releaseUncarriedVariables: true })
    expect(copy.componentPropertyTextAliases).toEqual({})
    expect(copy.componentPropertyAssignments).toEqual(fallback ? { 'new-text': '' } : {})
    expect(node.componentPropertyAssignments).toEqual({ text: '' })
  }
})

test('node preparation fails on missing runtime references before destination mutation', () => {
  const graph = new SceneGraph()
  const node = graph.createNode('INSTANCE', graph.getPages()[0].id, { componentId: 'missing' })
  expect(() => prepareNodeTransfer(node, references())).toThrow('Missing node transfer mapping')
})

test('node preparation lets go of bindings to variables the transfer does not carry, when asked', () => {
  const graph = new SceneGraph()
  const node = graph.createNode('INSTANCE', graph.getPages()[0].id, {
    componentId: 'component',
    boundVariables: { paddingLeft: 'token', opacity: 'gone' },
    componentPropertyAssignments: { text: 'Fallback' },
    componentPropertyTextAliases: { text: { variableId: 'gone', fallback: 'literal' } },
    styleRuns: [
      { start: 0, length: 2, style: { boundVariables: { 'fills/0/color': 'gone' } } },
      { start: 2, length: 2, style: { boundVariables: { fontSize: 'token' } } }
    ]
  })
  node.instanceOverrides.self.set(bindingOverrideField('opacity'), 'gone')
  node.instanceOverrides.self.set(bindingOverrideField('paddingLeft'), 'token')
  expect(() => prepareNodeTransfer(node, references())).toThrow('Missing variable transfer mapping')
  const result = prepareNodeTransfer(node, references(), { releaseUncarriedVariables: true })
  expect(result.boundVariables).toEqual({ paddingLeft: 'new-token' })
  expect(result.componentPropertyTextAliases).toEqual({})
  expect(result.componentPropertyAssignments).toEqual({ 'new-text': 'Fallback' })
  expect(result.styleRuns?.map((run) => run.style.boundVariables)).toEqual([
    {},
    { fontSize: 'new-token' }
  ])
  // The released override stays as an unbound claim, as unbinding in the instance leaves one.
  expect(result.instanceOverrides?.self).toEqual(
    new Map<string, unknown>([
      [bindingOverrideField('opacity'), null],
      [bindingOverrideField('paddingLeft'), 'new-token']
    ])
  )
})

test('node preparation remaps the collection a mode override is keyed by', () => {
  const graph = new SceneGraph()
  const node = graph.createNode('INSTANCE', graph.getPages()[0].id, { componentId: 'component' })
  node.instanceOverrides.self.set(variableModeOverrideField('set'), true)
  const result = prepareNodeTransfer(node, references())
  expect(result.instanceOverrides?.self).toEqual(
    new Map<string, unknown>([[variableModeOverrideField('new-set'), true]])
  )
})

test('node preparation remaps the variables a behaviour’s transition follows', () => {
  const graph = new SceneGraph()
  const behaviour = {
    kind: 'button' as const,
    booleans: {},
    texts: {},
    numbers: {},
    parts: {},
    transition: {
      duration: 0.15,
      easing: { easing: 'OUT_CUBIC' as const },
      durationVariableId: 'token',
      easingVariableId: 'left-behind'
    }
  }
  const set = graph.createNode('COMPONENT_SET', graph.getPages()[0].id, {
    pluginData: withBehaviour({ pluginData: [] }, behaviour)
  })
  const result = prepareNodeTransfer(set, references())
  // A variable the copy leaves behind is let go; the transition keeps its own value.
  expect(readBehaviour({ pluginData: result.pluginData ?? [] })?.transition).toEqual({
    duration: 0.15,
    easing: { easing: 'OUT_CUBIC' },
    durationVariableId: 'new-token'
  })
  expect(readBehaviour(set)?.transition?.durationVariableId).toBe('token')
})

test('node preparation remaps the EASING variables a layer’s keyframes follow', () => {
  const graph = new SceneGraph()
  const easing = { easing: 'OUT_CUBIC' as const }
  const value = (number: number) => ({ type: 'FLOAT' as const, value: number })
  const layer = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
    keyframeTracks: {
      opacity: {
        operation: 'SET',
        keyframes: [
          { time: 0, value: value(0), easing, easingVariableId: 'left-behind' },
          { time: 1, value: value(1), easing, easingVariableId: 'token' }
        ]
      }
    }
  })
  const result = prepareNodeTransfer(layer, references())
  // A variable the copy leaves behind is let go; the keyframe keeps its own easing.
  expect(result.keyframeTracks?.opacity.keyframes).toEqual([
    { time: 0, value: value(0), easing },
    { time: 1, value: value(1), easing, easingVariableId: 'new-token' }
  ])
  expect(layer.keyframeTracks.opacity.keyframes[1].easingVariableId).toBe('token')
})
