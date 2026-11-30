import { describe, expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'

import { renderJSX } from '#core/design-jsx'
import { FigmaAPI } from '#core/figma-api'

const X_BOX = `<Component name="XBox" w={100} h={100} bg="#FFFFFF">
  <Vector name="Art" x={0} y={0} w={100} h={100} stroke="#000000" strokeWidth={4} fill="#EEEEEE"
    d="M0 0 L100 0 L100 100 L0 100 Z"
    constraints={{ horizontal: "scale", vertical: "scale" }} />
  <Vector name="Pin" x={0} y={0} w={10} h={10} fill="#000000" d="M0 0 L10 0 L10 10 Z" />
</Component>`

function named(graph: SceneGraph, name: string): SceneNode {
  const node = [...graph.getAllNodes()].find((candidate) => candidate.name === name)
  if (!node) throw new Error(`no layer named ${name}`)
  return node
}

function childNamed(graph: SceneGraph, parent: SceneNode, name: string): SceneNode {
  const node = graph.getChildren(parent.id).find((child) => child.name === name)
  if (!node) throw new Error(`no child named ${name} in ${parent.name}`)
  return node
}

/** The far corner of a layer's path: where it draws to, whatever its box says. */
function pathExtent(node: SceneNode): [number, number] {
  const vertices = node.vectorNetwork?.vertices ?? []
  return vertices.reduce<[number, number]>(
    ([x, y], vertex) => [Math.max(x, vertex.x), Math.max(y, vertex.y)],
    [0, 0]
  )
}

async function stretchedInstance(width: number, height: number) {
  const graph = new SceneGraph()
  await renderJSX(graph, X_BOX)
  await renderJSX(
    graph,
    `<Frame name="Slot" flex="col" w={${width}} h={${height}}>
      <Instance name="Stretched" of="XBox" w="fill" h="fill" />
    </Frame>`
  )
  const instance = named(graph, 'Stretched')
  return { graph, instance, art: childNamed(graph, instance, 'Art') }
}

describe('a layer that auto layout resizes scales the paths its constraints scale', () => {
  test('an instance stretched to fill draws its scaled vector at its box', async () => {
    const { graph, instance, art } = await stretchedInstance(300, 150)
    expect([instance.width, instance.height]).toEqual([300, 150])
    expect([art.width, art.height]).toEqual([300, 150])
    expect(pathExtent(art)).toEqual([300, 150])
    const component = named(graph, 'XBox')
    expect(pathExtent(childNamed(graph, component, 'Art'))).toEqual([100, 100])
  })

  test('a layer its constraints only move keeps its path', async () => {
    const { graph, instance } = await stretchedInstance(300, 150)
    const pin = childNamed(graph, instance, 'Pin')
    expect([pin.width, pin.height]).toEqual([10, 10])
    expect(pathExtent(pin)).toEqual([10, 10])
  })

  test('the path follows the box when the layout shrinks it again', async () => {
    const { graph, art } = await stretchedInstance(300, 150)
    const figma = new FigmaAPI(graph)
    const slot = figma.getNodeById(named(graph, 'Slot').id)
    const vector = figma.getNodeById(art.id)
    if (slot?.type !== 'FRAME' || vector?.type !== 'VECTOR') throw new Error('missing layers')
    slot.resize(50, 80)
    expect([vector.width, vector.height]).toEqual([50, 80])
    expect(vector.vectorPaths[0].data).toBe('M0 0L50 0L50 80L0 80L0 0Z')
  })

  test('an absolute vector in a Hug frame scales its path as the frame grows', () => {
    const figma = new FigmaAPI(new SceneGraph())
    const frame = figma.createFrame()
    frame.layoutMode = 'HORIZONTAL'
    frame.layoutSizingHorizontal = 'HUG'
    frame.layoutSizingVertical = 'HUG'
    const label = figma.createRectangle()
    label.resize(100, 100)
    frame.appendChild(label)
    const art = figma.createVector()
    art.vectorPaths = [{ windingRule: 'NONZERO', data: 'M 0 0 L 100 0 L 100 100 L 0 100 Z' }]
    frame.appendChild(art)
    art.layoutPositioning = 'ABSOLUTE'
    art.x = 0
    art.y = 0
    art.constraints = { horizontal: 'SCALE', vertical: 'SCALE' }
    expect([frame.width, frame.height, art.width, art.height]).toEqual([100, 100, 100, 100])
    label.resize(200, 50)
    expect([art.width, art.height]).toEqual([200, 50])
    expect(art.vectorPaths[0].data).toBe('M0 0L200 0L200 50L0 50L0 0Z')
  })
})
