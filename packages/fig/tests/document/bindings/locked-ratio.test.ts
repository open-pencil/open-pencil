import { describe, expect, test } from 'bun:test'

import { materializeDocument } from '#fig/document/materialize'

import type { Vector } from '@open-pencil/kiwi/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { reconcileVariableBindingUpdates } from '@open-pencil/scene-graph/variables'
import { expectDefined } from '@open-pencil/test-support/assert'
import { guid } from '@open-pencil/test-support/fig/guid'

const PAGE = guid(2)
const COLLECTION = guid(3)
const MODES = [guid(10), guid(11)]

type SizeField = 'WIDTH' | 'HEIGHT'

function documentRecords(values: Record<number, readonly number[]>): NodeChange[] {
  return [
    { guid: guid(1), type: 'DOCUMENT' },
    { guid: PAGE, type: 'CANVAS', parentIndex: { guid: guid(1), position: '!' } },
    {
      guid: COLLECTION,
      type: 'VARIABLE_SET',
      variableSetModes: MODES.map((id, index) => ({ id, name: `Mode ${index}` }))
    },
    ...Object.entries(values).map(([localID, perMode]) => ({
      guid: guid(Number(localID)),
      type: 'VARIABLE' as const,
      variableResolvedType: 'FLOAT' as const,
      variableSetID: { guid: COLLECTION },
      variableDataValues: {
        entries: MODES.map((modeID, index) => ({
          modeID,
          variableData: { dataType: 'FLOAT' as const, value: { floatValue: perMode[index] } }
        }))
      }
    }))
  ]
}

function bindings(
  fields: Partial<Record<SizeField, number>>
): NodeChange['variableConsumptionMap'] {
  return {
    entries: Object.entries(fields).map(([variableField, variable]) => ({
      variableField: variableField as SizeField,
      variableData: { dataType: 'ALIAS' as const, value: { alias: { guid: guid(variable) } } }
    }))
  }
}

function layer(sourceId: string, changes: NodeChange[]) {
  const { graph, sources } = materializeDocument(changes)
  const id = sources.get(sourceId)
  const node = id ? graph.getNode(id) : undefined
  if (!node) {
    throw new Error(`Missing layer ${sourceId}`)
  }
  return { graph, node }
}

function boundRectangle(
  size: Vector,
  ratio: NodeChange['targetAspectRatio'],
  fields: Partial<Record<SizeField, number>>
): NodeChange {
  return {
    guid: guid(20),
    type: 'RECTANGLE',
    parentIndex: { guid: PAGE, position: 'a' },
    size,
    targetAspectRatio: ratio,
    variableConsumptionMap: bindings(fields)
  }
}

describe('a bound size keeps a locked aspect ratio', () => {
  for (const { name, ratio, height, width } of [
    { name: '2:1', ratio: { x: 2, y: 1 }, height: 40, width: 80 },
    { name: '1:3', ratio: { x: 10, y: 30 }, height: 90, width: 30 },
    { name: '16:9', ratio: { x: 160, y: 90 }, height: 50, width: 800 / 9 }
  ]) {
    test(`a bound height sets the width of a ${name} layer`, () => {
      const { node } = layer('1:20', [
        ...documentRecords({ 5: [height, height] }),
        boundRectangle({ x: 20, y: 20 }, { value: ratio }, { HEIGHT: 5 })
      ])
      expect(node.height).toBe(height)
      expect(node.width).toBeCloseTo(width, 10)
    })
  }

  test('a bound width sets the height', () => {
    const { node } = layer('1:20', [
      ...documentRecords({ 5: [120, 120] }),
      boundRectangle({ x: 20, y: 20 }, { value: { x: 160, y: 90 } }, { WIDTH: 5 })
    ])
    expect(node.width).toBe(120)
    expect(node.height).toBeCloseTo(67.5, 10)
  })

  test('two bound sizes take their values and leave the ratio', () => {
    const { node } = layer('1:20', [
      ...documentRecords({ 5: [70, 70], 6: [30, 30] }),
      boundRectangle({ x: 20, y: 20 }, { value: { x: 2, y: 1 } }, { WIDTH: 5, HEIGHT: 6 })
    ])
    expect(node.width).toBe(70)
    expect(node.height).toBe(30)
  })

  test('a bound height equal to the saved one keeps the saved width', () => {
    const { node } = layer('1:20', [
      ...documentRecords({ 5: [20, 20] }),
      boundRectangle({ x: 50, y: 20 }, { value: { x: 2, y: 1 } }, { HEIGHT: 5 })
    ])
    expect(node.height).toBe(20)
    expect(node.width).toBe(50)
  })

  test('a layer without a locked ratio keeps its width', () => {
    const { node } = layer('1:20', [
      ...documentRecords({ 5: [40, 40] }),
      boundRectangle({ x: 20, y: 20 }, undefined, { HEIGHT: 5 })
    ])
    expect(node.height).toBe(40)
    expect(node.width).toBe(20)
  })

  test('a ratio without a value leaves the layer unlocked', () => {
    const { node } = layer('1:20', [
      ...documentRecords({ 5: [40, 40] }),
      boundRectangle({ x: 20, y: 20 }, {} as NodeChange['targetAspectRatio'], { HEIGHT: 5 })
    ])
    expect(node.height).toBe(40)
    expect(node.width).toBe(20)
  })

  test('a width that fills an auto layout row is left to the layout', () => {
    const { node } = layer('1:20', [
      ...documentRecords({ 5: [40, 40] }),
      {
        guid: guid(19),
        type: 'FRAME',
        parentIndex: { guid: PAGE, position: 'a' },
        size: { x: 300, y: 100 },
        stackMode: 'HORIZONTAL'
      },
      {
        ...boundRectangle({ x: 20, y: 20 }, { value: { x: 2, y: 1 } }, { HEIGHT: 5 }),
        parentIndex: { guid: guid(19), position: 'a' },
        stackChildPrimaryGrow: 1
      }
    ])
    expect(node.height).toBe(40)
    expect(node.width).toBe(20)
  })
})

describe('a bound size in an instance keeps a locked aspect ratio', () => {
  function instanceRecords(child: Partial<NodeChange>, override: Partial<NodeChange>) {
    return [
      ...documentRecords({ 5: [20, 60] }),
      { guid: guid(30), type: 'SYMBOL', parentIndex: { guid: PAGE, position: 'a' } },
      {
        guid: guid(31),
        type: 'RECTANGLE',
        parentIndex: { guid: guid(30), position: 'a' },
        size: { x: 40, y: 20 },
        targetAspectRatio: { value: { x: 2, y: 1 } },
        ...child
      },
      {
        guid: guid(32),
        type: 'INSTANCE',
        parentIndex: { guid: PAGE, position: 'b' },
        variableModeBySetMap: {
          entries: [{ variableSetID: { guid: COLLECTION }, variableModeID: MODES[1] }]
        },
        symbolData: {
          symbolID: guid(30),
          symbolOverrides: [{ guidPath: { guids: [guid(31)] }, ...override }]
        }
      }
    ] as NodeChange[]
  }

  function loadedInstance(changes: NodeChange[]) {
    const { graph, node } = layer('1:32', changes)
    const child = expectDefined(graph.getChildren(node.id).at(0), 'instance child')
    return { graph, instance: node, child }
  }

  function instanceChild(changes: NodeChange[]) {
    return loadedInstance(changes).child
  }

  function importedBoundHeight() {
    const loaded = loadedInstance(
      instanceRecords({ variableConsumptionMap: bindings({ HEIGHT: 5 }) }, {})
    )
    const collection = expectDefined(
      [...loaded.graph.variableCollections.values()].at(0),
      'collection'
    )
    const variable = expectDefined([...loaded.graph.variables.values()].at(0), 'variable')
    const [componentMode, instanceMode] = collection.modes.map((mode) => mode.modeId)
    return { ...loaded, collection, variable, componentMode, instanceMode }
  }

  test('a height the component binds sets the width in the instance mode', () => {
    const child = instanceChild(
      instanceRecords({ variableConsumptionMap: bindings({ HEIGHT: 5 }) }, {})
    )
    expect(child.height).toBe(60)
    expect(child.width).toBe(120)
  })

  test('a height the instance binds sets the width', () => {
    const child = instanceChild(
      instanceRecords({}, { variableConsumptionMap: bindings({ HEIGHT: 5 }) })
    )
    expect(child.height).toBe(60)
    expect(child.width).toBe(120)
  })

  test('switching the imported instance to the component mode restores the component size', () => {
    const { graph, instance, child, collection, componentMode } = importedBoundHeight()

    graph.updateNode(instance.id, {
      variableModes: { [collection.id]: expectDefined(componentMode, 'component mode') }
    })
    reconcileVariableBindingUpdates(graph, { subtrees: [instance.id] })

    expect([child.width, child.height]).toEqual([40, 20])
  })

  test('editing the variable after import moves the width with the height', () => {
    const { graph, child, variable, instanceMode } = importedBoundHeight()

    variable.valuesByMode[expectDefined(instanceMode, 'instance mode')] = 30
    reconcileVariableBindingUpdates(graph, { variables: [variable.id] })

    expect([child.width, child.height]).toEqual([60, 30])
  })

  test('syncing the imported instance keeps the ratio', () => {
    const { graph, instance, child } = importedBoundHeight()

    graph.syncInstance(instance.id)

    expect([child.width, child.height]).toEqual([120, 60])
  })

  test('a component edit synced after import keeps the ratio', () => {
    const { graph, instance, child } = importedBoundHeight()
    const componentId = expectDefined(instance.componentId, 'component')
    const shape = expectDefined(graph.getChildren(componentId).at(0), 'component child')

    graph.updateNode(shape.id, { opacity: 0.5 })
    graph.syncInstances(componentId)

    expect(child.opacity).toBe(0.5)
    expect([child.width, child.height]).toEqual([120, 60])
  })

  test('an instance that unlocks the ratio keeps the width', () => {
    const child = instanceChild(
      instanceRecords(
        { variableConsumptionMap: bindings({ HEIGHT: 5 }) },
        { targetAspectRatio: {} as NodeChange['targetAspectRatio'] }
      )
    )
    expect(child.height).toBe(60)
    expect(child.width).toBe(40)
  })
})
