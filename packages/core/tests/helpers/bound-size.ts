import { expect } from 'bun:test'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'

import { reconcileVariableLayouts } from '#core/layout/variables'

export function sizedFrame(widths: [number, number], heights: [number, number] = [100, 100]) {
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

export function boxOf(node: SceneNode) {
  return [node.x, node.y, node.width, node.height]
}

export function placedOverSwitches(
  tokens: { id: string; defaultModeId: string },
  setMode: (modeId: string) => void,
  layers: SceneNode[]
) {
  const steps: number[][][] = []
  for (let round = 0; round < 3; round++) {
    for (const mode of ['small', tokens.defaultModeId]) {
      setMode(mode)
      steps.push(layers.map((layer) => [...boxOf(layer), Number(layer.flipX), Number(layer.flipY)]))
    }
  }
  return steps
}

export function expectClose(
  values: readonly number[],
  expected: readonly number[],
  digits: number
) {
  expect(values).toHaveLength(expected.length)
  values.forEach((value, at) => {
    expect(value).toBeCloseTo(expected[at], digits)
  })
}
