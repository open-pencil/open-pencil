import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { reconcileVariableBindings, type BindingScope } from '@open-pencil/scene-graph/variables'

import { computeAllLayouts, computeLayout, setTextMeasurer } from '#core/layout'
import { reconcileVariableLayouts } from '#core/layout/variables'

function buildDocument() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const tokens = graph.createCollection('Tokens')
  const compact = 'compact'
  graph.addMode(tokens.id, compact, 'Compact')
  const comfortable = tokens.defaultModeId
  const padding = graph.createVariable('Padding', 'FLOAT', tokens.id, 16)
  const gap = graph.createVariable('Gap', 'FLOAT', tokens.id, 12)
  const size = graph.createVariable('Size', 'FLOAT', tokens.id, 40)
  const inset = graph.createVariable('Inset', 'FLOAT', tokens.id, { aliasId: padding.id })
  const label = graph.createVariable('Label', 'STRING', tokens.id, 'Save')
  padding.valuesByMode[compact] = 4
  gap.valuesByMode[compact] = 2
  size.valuesByMode[compact] = 24
  inset.valuesByMode[compact] = 6
  label.valuesByMode[compact] = 'Save as draft'

  const autoLayout = (direction: 'HORIZONTAL' | 'VERTICAL'): Partial<SceneNode> => ({
    layoutMode: direction,
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'HUG'
  })
  const outer = graph.createNode('FRAME', page.id, {
    ...autoLayout('VERTICAL'),
    boundVariables: { itemSpacing: gap.id, paddingTop: padding.id }
  })
  for (let row = 0; row < 3; row++) {
    const rowFrame = graph.createNode('FRAME', outer.id, {
      ...autoLayout('HORIZONTAL'),
      boundVariables: { paddingLeft: padding.id, itemSpacing: gap.id }
    })
    const card = graph.createNode(row === 1 ? 'INSTANCE' : 'FRAME', rowFrame.id, {
      ...autoLayout('VERTICAL'),
      boundVariables: { paddingTop: inset.id, paddingBottom: inset.id }
    })
    if (row === 1) {
      card.source.format = 'fig'
    }
    graph.createNode('RECTANGLE', card.id, {
      width: 10,
      height: 10,
      boundVariables: { width: size.id, height: size.id }
    })
    graph.createNode('RECTANGLE', rowFrame.id, { width: 20, height: 8 })
    graph.createNode('TEXT', rowFrame.id, {
      text: 'Save',
      textAutoResize: 'WIDTH_AND_HEIGHT',
      boundVariables: { text: label.id }
    })
  }
  computeAllLayouts(graph)
  return { graph, tokens, compact, comfortable, padding, outer }
}

type Document = ReturnType<typeof buildDocument>

function layOutEachChangedLayer(graph: SceneGraph, scope: BindingScope): void {
  for (const id of reconcileVariableBindings(graph, scope)) {
    computeLayout(graph, id)
    computeAllLayouts(graph, id)
    let parentId = graph.getNode(id)?.parentId
    while (parentId) {
      const parent = graph.getNode(parentId)
      if (parent?.layoutMode !== 'NONE') {
        computeLayout(graph, parentId)
      }
      parentId = parent?.parentId
    }
  }
}

function geometry(graph: SceneGraph) {
  return graph
    .flattenTree(graph.getPages()[0].id)
    .map(({ node }) => [node.type, node.x, node.y, node.width, node.height])
}

function expectSameLayoutAsPerLayer(change: (document: Document) => BindingScope) {
  const perLayer = buildDocument()
  const batched = buildDocument()
  const before = geometry(batched.graph)
  layOutEachChangedLayer(perLayer.graph, change(perLayer))
  reconcileVariableLayouts(batched.graph, change(batched))
  expect(geometry(batched.graph)).toEqual(geometry(perLayer.graph))
  expect(geometry(batched.graph)).not.toEqual(before)
}

describe('reconcileVariableLayouts', () => {
  beforeEach(() => setTextMeasurer((node) => ({ width: node.text.length * 8, height: 16 })))
  afterEach(() => setTextMeasurer(null))

  test('an explicit mode on a container lays its layers out as one layer at a time would', () => {
    expectSameLayoutAsPerLayer(({ graph, tokens, compact, outer }) => {
      graph.updateNode(outer.id, { variableModes: { [tokens.id]: compact } })
      return { subtrees: [outer.id] }
    })
  })

  test('an explicit mode on one nested layer reflows the layouts around it', () => {
    expectSameLayoutAsPerLayer(({ graph, tokens, compact, outer }) => {
      const middleRow = outer.childIds[1]
      graph.updateNode(middleRow, { variableModes: { [tokens.id]: compact } })
      return { subtrees: [middleRow] }
    })
  })

  test('a page mode change lays out every layer it reaches as one layer at a time would', () => {
    expectSameLayoutAsPerLayer(({ graph, tokens, compact }) => {
      const page = graph.getPages()[0]
      graph.updateNode(page.id, { variableModes: { [tokens.id]: compact } })
      return { subtrees: [page.id] }
    })
  })

  test('a value edit through an alias lays out as one layer at a time would', () => {
    expectSameLayoutAsPerLayer(({ padding, comfortable }) => {
      padding.valuesByMode[comfortable] = 30
      return { variables: [padding.id] }
    })
  })

  test('a text outside auto layout resizes to a bound font size', () => {
    setTextMeasurer((node) => ({ width: node.text.length * node.fontSize, height: node.fontSize }))
    const graph = new SceneGraph()
    const tokens = graph.createCollection('Tokens')
    graph.addMode(tokens.id, 'large', 'Large')
    const size = graph.createVariable('Size', 'FLOAT', tokens.id, 10)
    size.valuesByMode.large = 20
    const label = graph.createNode('TEXT', graph.getPages()[0].id, {
      text: 'Save',
      fontSize: 10,
      width: 40,
      height: 10,
      textAutoResize: 'WIDTH_AND_HEIGHT',
      boundVariables: { fontSize: size.id }
    })

    graph.updateNode(graph.getPages()[0].id, { variableModes: { [tokens.id]: 'large' } })
    reconcileVariableLayouts(graph, { variables: [size.id] })

    expect([label.fontSize, label.width, label.height]).toEqual([20, 80, 20])
  })

  test('a layer scaled by its constraints follows its Hug frame once per change', () => {
    const graph = new SceneGraph()
    const tokens = graph.createCollection('Tokens')
    graph.addMode(tokens.id, 'compact', 'Compact')
    const width = graph.createVariable('Width', 'FLOAT', tokens.id, 100)
    width.valuesByMode.compact = 60
    const hug = { primaryAxisSizing: 'HUG', counterAxisSizing: 'HUG' } as const
    const outer = graph.createNode('FRAME', graph.getPages()[0].id, {
      layoutMode: 'VERTICAL',
      ...hug
    })
    const row = graph.createNode('FRAME', outer.id, { layoutMode: 'HORIZONTAL', ...hug })
    const button = graph.createNode('FRAME', row.id, { layoutMode: 'HORIZONTAL', ...hug })
    graph.createNode('RECTANGLE', button.id, {
      width: 100,
      height: 20,
      boundVariables: { width: width.id }
    })
    graph.createNode('RECTANGLE', row.id, {
      width: 10,
      height: 10,
      boundVariables: { height: width.id }
    })
    const badge = graph.createNode('RECTANGLE', button.id, {
      x: 10,
      width: 80,
      height: 20,
      layoutPositioning: 'ABSOLUTE',
      horizontalConstraint: 'SCALE'
    })
    computeAllLayouts(graph)

    graph.updateNode(outer.id, { variableModes: { [tokens.id]: 'compact' } })
    reconcileVariableLayouts(graph, { subtrees: [outer.id] })

    expect(button.width).toBe(60)
    expect(badge.width).toBe(48)
  })

  describe('a layer a variable resizes places its layers by their constraints', () => {
    function boundSizeDocument(type: 'FRAME' | 'COMPONENT') {
      const graph = new SceneGraph()
      const page = graph.getPages()[0]
      const tokens = graph.createCollection('Sizes')
      graph.addMode(tokens.id, 'small', 'Small')
      const width = graph.createVariable('Width', 'FLOAT', tokens.id, 100)
      const height = graph.createVariable('Height', 'FLOAT', tokens.id, 100)
      width.valuesByMode.small = 60
      height.valuesByMode.small = 40
      const box = graph.createNode(type, page.id, {
        width: 100,
        height: 100,
        boundVariables: { width: width.id, height: height.id }
      })
      const layer = (name: string, props: Partial<SceneNode>) =>
        graph.createNode('RECTANGLE', box.id, { name, ...props })
      layer('pinned', { x: 10, y: 10, width: 20, height: 20 })
      layer('far', {
        x: 70,
        y: 70,
        width: 20,
        height: 20,
        horizontalConstraint: 'MAX',
        verticalConstraint: 'MAX'
      })
      layer('centered', {
        x: 40,
        y: 40,
        width: 20,
        height: 20,
        horizontalConstraint: 'CENTER',
        verticalConstraint: 'CENTER'
      })
      layer('scaled', {
        x: 10,
        y: 10,
        width: 80,
        height: 80,
        horizontalConstraint: 'SCALE',
        verticalConstraint: 'SCALE'
      })
      layer('stretched', {
        x: 10,
        y: 10,
        width: 80,
        height: 80,
        horizontalConstraint: 'STRETCH',
        verticalConstraint: 'STRETCH'
      })
      const row = graph.createNode('FRAME', box.id, {
        name: 'row',
        x: 0,
        y: 0,
        width: 100,
        height: 20,
        layoutMode: 'HORIZONTAL',
        horizontalConstraint: 'STRETCH'
      })
      graph.createNode('RECTANGLE', row.id, {
        name: 'cell',
        width: 10,
        height: 20,
        layoutGrow: 1
      })
      computeAllLayouts(graph)
      return { graph, tokens, width, height, box }
    }

    function boxes(graph: SceneGraph, parentId: string) {
      const placed: Record<string, number[]> = {}
      for (const { node } of graph.flattenTree(parentId)) {
        placed[node.name] = [node.x, node.y, node.width, node.height]
      }
      return placed
    }

    const smallBoxes = {
      pinned: [10, 10, 20, 20],
      far: [30, 10, 20, 20],
      centered: [20, 10, 20, 20],
      scaled: [6, 4, 48, 32],
      stretched: [10, 10, 40, 20],
      row: [0, 0, 60, 20],
      cell: [0, 0, 60, 20]
    }

    test('as a mode set on the layer resizes it', () => {
      const { graph, tokens, box } = boundSizeDocument('FRAME')

      graph.updateNode(box.id, { variableModes: { [tokens.id]: 'small' } })
      reconcileVariableLayouts(graph, { subtrees: [box.id] })

      expect([box.width, box.height]).toEqual([60, 40])
      expect(boxes(graph, box.id)).toMatchObject(smallBoxes)
    })

    test('as a value edit resizes it', () => {
      const { graph, tokens, width, height, box } = boundSizeDocument('FRAME')

      width.valuesByMode[tokens.defaultModeId] = 60
      height.valuesByMode[tokens.defaultModeId] = 40
      reconcileVariableLayouts(graph, { variables: [width.id, height.id] })

      expect(boxes(graph, box.id)).toMatchObject(smallBoxes)
    })

    test('in an instance set to another mode', () => {
      const { graph, tokens, box } = boundSizeDocument('COMPONENT')
      const instance = graph.createInstance(box.id, graph.getPages()[0].id)
      if (!instance) {
        throw new Error('instance not created')
      }

      graph.updateNode(instance.id, { variableModes: { [tokens.id]: 'small' } })
      reconcileVariableLayouts(graph, { subtrees: [instance.id] })

      expect([instance.width, instance.height]).toEqual([60, 40])
      expect(boxes(graph, instance.id)).toMatchObject(smallBoxes)
    })

    test('through nested layers, keeping a size a binding sets', () => {
      const { graph, tokens, width, box } = boundSizeDocument('FRAME')
      const panel = graph.createNode('FRAME', box.id, {
        name: 'panel',
        width: 100,
        height: 100,
        horizontalConstraint: 'SCALE',
        verticalConstraint: 'SCALE'
      })
      graph.createNode('RECTANGLE', panel.id, {
        name: 'inner',
        x: 50,
        y: 50,
        width: 50,
        height: 50,
        horizontalConstraint: 'SCALE',
        verticalConstraint: 'SCALE'
      })
      const sized = graph.createNode('FRAME', box.id, {
        name: 'sized',
        width: 100,
        height: 100,
        horizontalConstraint: 'STRETCH',
        verticalConstraint: 'STRETCH',
        boundVariables: { width: width.id }
      })
      graph.createNode('RECTANGLE', sized.id, {
        name: 'edge',
        x: 80,
        width: 20,
        height: 20,
        horizontalConstraint: 'MAX'
      })

      graph.updateNode(box.id, { variableModes: { [tokens.id]: 'small' } })
      reconcileVariableLayouts(graph, { subtrees: [box.id] })

      expect(boxes(graph, box.id)).toMatchObject({
        panel: [0, 0, 60, 40],
        inner: [30, 20, 30, 20],
        sized: [0, 0, 60, 40],
        edge: [40, 0, 20, 20]
      })
    })
  })

  describe('placing the layers of a layer a variable resizes', () => {
    function sizedFrame(widths: [number, number], heights: [number, number] = [100, 100]) {
      const graph = new SceneGraph()
      const tokens = graph.createCollection('Sizes')
      graph.addMode(tokens.id, 'small', 'Small')
      const width = graph.createVariable('Width', 'FLOAT', tokens.id, widths[0])
      const height = graph.createVariable('Height', 'FLOAT', tokens.id, heights[0])
      width.valuesByMode.small = widths[1]
      height.valuesByMode.small = heights[1]
      const box = graph.createNode('FRAME', graph.getPages()[0].id, {
        width: widths[0],
        height: heights[0],
        boundVariables: { width: width.id, height: height.id }
      })
      const setMode = (modeId: string) => {
        graph.updateNode(box.id, { variableModes: { [tokens.id]: modeId } })
        reconcileVariableLayouts(graph, { subtrees: [box.id] })
      }
      return { graph, tokens, box, setMode }
    }

    function boxOf(node: SceneNode) {
      return [node.x, node.y, node.width, node.height]
    }

    test('keeps its layers where they were through a mode of size zero', () => {
      const { graph, tokens, box, setMode } = sizedFrame([100, 0])
      const far = graph.createNode('RECTANGLE', box.id, {
        x: 80,
        width: 20,
        height: 20,
        horizontalConstraint: 'MAX'
      })
      const scaled = graph.createNode('RECTANGLE', box.id, {
        x: 10,
        width: 80,
        height: 20,
        horizontalConstraint: 'SCALE'
      })

      setMode('small')
      setMode(tokens.defaultModeId)

      expect([boxOf(far), boxOf(scaled)]).toEqual([
        [80, 0, 20, 20],
        [10, 0, 80, 20]
      ])
    })

    test('keeps the size a binding gives a layer that stretches', () => {
      const { graph, tokens, box, setMode } = sizedFrame([100, 60])
      const fixed = graph.createVariable('Fixed', 'FLOAT', tokens.id, 80)
      fixed.valuesByMode.small = 80
      const bar = graph.createNode('RECTANGLE', box.id, {
        x: 10,
        width: 80,
        height: 20,
        horizontalConstraint: 'STRETCH',
        boundVariables: { width: fixed.id }
      })

      setMode('small')

      expect(boxOf(bar)).toEqual([10, 0, 80, 20])
    })

    test('scales a vector with a bound width to the box it ends with', () => {
      const { graph, tokens, box, setMode } = sizedFrame([100, 60], [100, 40])
      const side = graph.createVariable('Side', 'FLOAT', tokens.id, 20)
      side.valuesByMode.small = 10
      const vector = graph.createNode('VECTOR', box.id, {
        x: 10,
        y: 10,
        width: 20,
        height: 20,
        horizontalConstraint: 'SCALE',
        verticalConstraint: 'SCALE',
        boundVariables: { width: side.id },
        vectorNetwork: {
          vertices: [
            { x: 0, y: 0 },
            { x: 20, y: 0 },
            { x: 20, y: 20 }
          ],
          segments: [
            { start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
            { start: 1, end: 2, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }
          ],
          regions: []
        }
      })

      setMode('small')

      expect(boxOf(vector)).toEqual([6, 4, 10, 8])
      expect(vector.vectorNetwork?.vertices.map(({ x, y }) => [x, y])).toEqual([
        [0, 0],
        [10, 0],
        [10, 8]
      ])
    })

    test('places the absolute layers of an auto layout it stretches', () => {
      const { graph, box, setMode } = sizedFrame([100, 60])
      const row = graph.createNode('FRAME', box.id, {
        width: 100,
        height: 30,
        layoutMode: 'HORIZONTAL',
        primaryAxisSizing: 'FIXED',
        counterAxisSizing: 'FIXED',
        horizontalConstraint: 'STRETCH'
      })
      const badge = graph.createNode('RECTANGLE', row.id, {
        x: 80,
        width: 20,
        height: 10,
        layoutPositioning: 'ABSOLUTE',
        horizontalConstraint: 'MAX'
      })
      computeAllLayouts(graph)

      setMode('small')

      expect([row.width, badge.x]).toEqual([60, 40])
    })

    test('writes nothing to a layer that stays where it is', () => {
      const { graph, box, setMode } = sizedFrame([100, 60])
      const pinned = graph.createNode('RECTANGLE', box.id, { x: 10, width: 20, height: 20 })
      const written: string[] = []
      graph.onNodeEvents({ updated: (id) => written.push(id) })

      setMode('small')

      expect(written).not.toContain(pinned.id)
    })

    test('gives back the starting layout when the mode switches there and back', () => {
      const { graph, tokens, box, setMode } = sizedFrame([100, 37], [100, 53])
      const group = graph.createNode('GROUP', box.id, { x: 10, y: 10, width: 60, height: 50 })
      graph.createNode('RECTANGLE', group.id, {
        width: 40,
        height: 35,
        horizontalConstraint: 'SCALE',
        verticalConstraint: 'SCALE'
      })
      graph.createNode('ELLIPSE', group.id, {
        x: 45,
        y: 5,
        width: 15,
        height: 45,
        horizontalConstraint: 'MAX',
        verticalConstraint: 'CENTER'
      })
      const layout = () =>
        graph.flattenTree(box.id).map(({ node }) => boxOf(node).map((value) => value.toFixed(9)))
      const start = layout()

      setMode('small')
      setMode(tokens.defaultModeId)

      expect(layout()).toEqual(start)
    })
  })
})
