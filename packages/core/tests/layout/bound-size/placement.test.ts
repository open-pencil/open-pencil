import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { boxOf, sizedFrame } from '#core-tests/helpers/bound-size'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { setInstanceOverride } from '@open-pencil/scene-graph/instances/overrides'

import { computeAllLayouts, setTextMeasurer } from '#core/layout'
import { reconcileVariableLayouts } from '#core/layout/variables'

describe('the layers of a layer a variable resizes', () => {
  beforeEach(() => setTextMeasurer((node) => ({ width: node.text.length * 8, height: 16 })))
  afterEach(() => setTextMeasurer(null))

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

    test('moves nothing in a Hug auto layout whose bound width layout overrides', () => {
      const graph = new SceneGraph()
      const tokens = graph.createCollection('Sizes')
      graph.addMode(tokens.id, 'small', 'Small')
      const width = graph.createVariable('Width', 'FLOAT', tokens.id, 100)
      width.valuesByMode.small = 60
      const row = graph.createNode('FRAME', graph.getPages()[0].id, {
        width: 40,
        height: 20,
        layoutMode: 'HORIZONTAL',
        primaryAxisSizing: 'HUG',
        counterAxisSizing: 'HUG',
        boundVariables: { width: width.id }
      })
      graph.createNode('RECTANGLE', row.id, { width: 40, height: 20 })
      const badge = graph.createNode('RECTANGLE', row.id, {
        x: 30,
        width: 10,
        height: 10,
        layoutPositioning: 'ABSOLUTE',
        horizontalConstraint: 'MAX'
      })
      computeAllLayouts(graph)
      const placed: number[] = []

      for (const mode of ['small', tokens.defaultModeId, 'small', tokens.defaultModeId]) {
        graph.updateNode(row.id, { variableModes: { [tokens.id]: mode } })
        reconcileVariableLayouts(graph, { subtrees: [row.id] })
        placed.push(badge.x)
      }

      expect(placed).toEqual([30, 30, 30, 30])
    })

    test('fits a group around a layer that keeps the size a binding gives it', () => {
      const { graph, tokens, box, setMode } = sizedFrame([200, 100])
      const fixed = graph.createVariable('Fixed', 'FLOAT', tokens.id, 180)
      fixed.valuesByMode.small = 180
      const group = graph.createNode('GROUP', box.id, { x: 10, y: 10, width: 180, height: 60 })
      const bar = graph.createNode('RECTANGLE', group.id, {
        width: 180,
        height: 20,
        horizontalConstraint: 'STRETCH',
        boundVariables: { width: fixed.id }
      })
      const dot = graph.createNode('RECTANGLE', group.id, { y: 40, width: 20, height: 20 })

      setMode('small')

      expect([boxOf(group), boxOf(bar), boxOf(dot)]).toEqual([
        [10, 10, 180, 60],
        [0, 0, 180, 20],
        [0, 40, 20, 20]
      ])
    })

    test('keeps the place of a bound layer whose stretch would turn it over', () => {
      const { graph, tokens, box, setMode } = sizedFrame([200, 4])
      const fixed = graph.createVariable('Fixed', 'FLOAT', tokens.id, 180)
      fixed.valuesByMode.small = 180
      const bar = graph.createNode('RECTANGLE', box.id, {
        x: 10,
        width: 180,
        height: 20,
        horizontalConstraint: 'STRETCH',
        boundVariables: { width: fixed.id }
      })

      setMode('small')

      expect([...boxOf(bar), bar.flipX]).toEqual([10, 0, 180, 20, false])
    })

    test('measures a text that grows in height again at the width it stretches to', () => {
      setTextMeasurer((node, maxWidth) => {
        const line = node.text.length * 6
        const width = maxWidth ?? line
        return { width: Math.min(line, width), height: 15 * Math.ceil(line / width) }
      })
      const { graph, box, setMode } = sizedFrame([200, 80])
      const label = graph.createNode('TEXT', box.id, {
        x: 10,
        y: 10,
        width: 180,
        height: 15,
        text: 'a'.repeat(30),
        textAutoResize: 'HEIGHT',
        horizontalConstraint: 'STRETCH'
      })

      setMode('small')

      expect(boxOf(label)).toEqual([10, 10, 60, 45])
    })

    test('stretches a layer whose width binding resolves to no number', () => {
      const { graph, tokens, box, setMode } = sizedFrame([200, 100])
      const aliasToMissing = graph.createVariable('Gone', 'FLOAT', tokens.id, {
        aliasId: 'VariableID:missing'
      })
      const colour = graph.createVariable('Ink', 'COLOR', tokens.id, { r: 0, g: 0, b: 0, a: 1 })
      const label = graph.createVariable('Label', 'STRING', tokens.id, 'wide')
      const bar = (variableId: string) =>
        graph.createNode('RECTANGLE', box.id, {
          x: 10,
          width: 180,
          height: 20,
          horizontalConstraint: 'STRETCH',
          boundVariables: { width: variableId }
        })
      const bars = ['VariableID:missing', aliasToMissing.id, colour.id, label.id].map(bar)

      setMode('small')

      expect(bars.map(boxOf)).toEqual(bars.map(() => [10, 0, 80, 20]))
    })

    test('places the absolute layers of a Hug row at the size layout gives it back', () => {
      const { graph, tokens, box, setMode } = sizedFrame([200, 160])
      const rowHeight = graph.createVariable('Row height', 'FLOAT', tokens.id, 40)
      rowHeight.valuesByMode.small = 30
      const row = graph.createNode('FRAME', box.id, {
        x: 20,
        y: 10,
        width: 80,
        height: 40,
        layoutMode: 'HORIZONTAL',
        primaryAxisSizing: 'HUG',
        counterAxisSizing: 'FIXED',
        horizontalConstraint: 'STRETCH',
        boundVariables: { height: rowHeight.id }
      })
      graph.createNode('RECTANGLE', row.id, { width: 80, height: 20 })
      const badge = graph.createNode('RECTANGLE', row.id, {
        x: 70,
        y: 30,
        width: 10,
        height: 10,
        layoutPositioning: 'ABSOLUTE',
        horizontalConstraint: 'MAX',
        verticalConstraint: 'MAX'
      })
      computeAllLayouts(graph)

      setMode('small')

      expect([boxOf(row), boxOf(badge)]).toEqual([
        [20, 10, 80, 30],
        [70, 20, 10, 10]
      ])
    })

    test('stretches an instance layer whose bound width the instance overrides', () => {
      const { graph, tokens, box, setMode } = sizedFrame([200, 160])
      const barWidth = graph.createVariable('Bar width', 'FLOAT', tokens.id, 80)
      const component = graph.createNode('COMPONENT', graph.getPages()[0].id, {
        y: 200,
        width: 100,
        height: 40
      })
      graph.createNode('RECTANGLE', component.id, {
        x: 10,
        y: 10,
        width: 80,
        height: 20,
        horizontalConstraint: 'STRETCH',
        boundVariables: { width: barWidth.id }
      })
      const instance = graph.createInstance(component.id, box.id)
      if (!instance) {
        throw new Error('Could not create the instance')
      }
      graph.updateNode(instance.id, { x: 50, y: 10, horizontalConstraint: 'STRETCH' })
      const bar = graph.getChildren(instance.id)[0]
      graph.updateNode(bar.id, { width: 60 })
      setInstanceOverride(instance.instanceOverrides, instance.id, bar.id, 'width')

      setMode('small')
      const narrowed = boxOf(bar)
      setMode(tokens.defaultModeId)

      expect([narrowed, boxOf(bar)]).toEqual([
        [10, 10, 20, 20],
        [10, 10, 60, 20]
      ])
    })

    test('keeps a bound stroke weight on the text on a path it stretches', () => {
      const { graph, tokens, box, setMode } = sizedFrame([200, 200], [200, 300])
      const fixed = graph.createVariable('Fixed', 'FLOAT', tokens.id, 100)
      const weight = graph.createVariable('Weight', 'FLOAT', tokens.id, 4)
      const pathText = (boundVariables: Record<string, string>) =>
        graph.createNode('TEXT', box.id, {
          x: 10,
          y: 10,
          width: 100,
          height: 100,
          text: 'abc',
          textPathData: {
            network: {
              vertices: [
                { x: 0, y: 50 },
                { x: 100, y: 50 }
              ],
              segments: [
                { start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }
              ],
              regions: []
            },
            normalizedSize: { x: 100, y: 100 },
            tValue: 0,
            forward: true
          },
          textPathBox: { x: 0, y: 0, width: 100, height: 100 },
          derivedTextGlyphs: [
            { commandsBlob: new Uint8Array(4), x: 10, y: 40, fontSize: 12, rotation: -0.2 }
          ],
          strokes: [
            {
              type: 'SOLID',
              color: { r: 0, g: 0, b: 0, a: 1 },
              weight: 4,
              opacity: 1,
              visible: true,
              align: 'CENTER'
            }
          ],
          strokeWeight: 4,
          verticalConstraint: 'STRETCH',
          boundVariables
        })
      const boundWidth = pathText({ width: fixed.id, strokeWeight: weight.id })
      const freeWidth = pathText({ strokeWeight: weight.id })

      setMode('small')

      expect(
        [boundWidth, freeWidth].map((text) => [
          text.height,
          text.strokeWeight,
          text.strokes[0].weight
        ])
      ).toEqual([
        [200, 4, 4],
        [200, 4, 4]
      ])
    })
  })
})
