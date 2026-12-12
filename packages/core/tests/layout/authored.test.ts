import { afterEach, describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { connectorRouteEnds, connectorSublayers } from '@open-pencil/scene-graph/connectors'
import type { Rect } from '@open-pencil/scene-graph/primitives'
import { getNodeOrThrow } from '@open-pencil/test-support/assert'

import { renderJSX } from '#core/design-jsx'
import { layoutAuthoredNodes, setTextMeasurer } from '#core/layout'

afterEach(() => setTextMeasurer(null))

function measureByLength() {
  setTextMeasurer((node, maxWidth) => {
    const width = (node.text?.length ?? 0) * 10
    if (maxWidth && width > maxWidth) return { width: maxWidth, height: 40 }
    return { width, height: 20 }
  })
}

/** Whether a connector's drawn line runs through the inside of `box`, in page coordinates. */
function routeCrosses(graph: SceneGraph, connectorId: string, box: Rect): boolean {
  const node = getNodeOrThrow(graph, connectorId)
  const points = (connectorSublayers(graph, node)?.line.vectorNetwork?.vertices ?? []).map(
    (vertex) => ({ x: node.x + vertex.x, y: node.y + vertex.y })
  )
  if (points.length < 2) return true
  return points.slice(1).some((to, index) => {
    const from = points[index]
    return (
      Math.max(from.x, to.x) > box.x &&
      Math.min(from.x, to.x) < box.x + box.width &&
      Math.max(from.y, to.y) > box.y &&
      Math.min(from.y, to.y) < box.y + box.height
    )
  })
}

describe('laying out authored content', () => {
  test('lays out the new layers and the auto layout holding them, not the rest of the page', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const row = graph.createNode('FRAME', page, { layoutMode: 'HORIZONTAL', itemSpacing: 10 })
    const first = graph.createNode('FRAME', row.id, { width: 40, height: 40 })
    const elsewhere = graph.createNode('FRAME', page, { layoutMode: 'HORIZONTAL', x: 500 })
    const untouched = graph.createNode('FRAME', elsewhere.id, { x: 77, width: 40, height: 40 })
    const added = graph.createNode('FRAME', row.id, { width: 40, height: 40 })

    layoutAuthoredNodes(graph, [added.id])

    expect(graph.getNode(first.id)?.x).toBe(0)
    expect(graph.getNode(added.id)?.x).toBe(50)
    expect(graph.getNode(untouched.id)?.x).toBe(77)
  })

  test('a layer added inside an imported instance leaves the instance as its file saved it', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const fig = (id: string) => ({ ...page.source, format: 'fig' as const, id })
    const instance = graph.createNode('INSTANCE', page.id, {
      width: 300,
      height: 40,
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'FIXED',
      counterAxisSizing: 'FIXED',
      source: fig('1:1')
    })
    // Where the file saved it, not where laying out the instance would put it.
    const icon = graph.createNode('RECTANGLE', instance.id, {
      x: 100,
      width: 16,
      height: 16,
      source: fig('1:2')
    })
    const added = graph.createNode('FRAME', instance.id, { x: 200, width: 40, height: 40 })

    layoutAuthoredNodes(graph, [added.id])

    expect(graph.getNode(icon.id)?.x).toBe(100)
    expect(graph.getNode(added.id)?.x).toBe(200)
  })

  test('text that resizes to its content is measured outside auto layout too', () => {
    measureByLength()
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const frame = graph.createNode('FRAME', page, { width: 300, height: 200 })
    const hugging = graph.createNode('TEXT', frame.id, {
      text: 'Hello',
      textAutoResize: 'WIDTH_AND_HEIGHT'
    })
    const wrapping = graph.createNode('TEXT', frame.id, {
      text: 'A longer line',
      width: 60,
      textAutoResize: 'HEIGHT'
    })
    const fixed = graph.createNode('TEXT', frame.id, { text: 'Fixed', textAutoResize: 'NONE' })

    layoutAuthoredNodes(graph, [frame.id])

    expect(graph.getNode(hugging.id)).toMatchObject({ width: 50, height: 20 })
    expect(graph.getNode(wrapping.id)).toMatchObject({ width: 60, height: 40 })
    expect(graph.getNode(fixed.id)).toMatchObject({ width: 100, height: 100 })
  })

  test('wrapping text that layout stretches takes the height of its lines', () => {
    // No measurer, as headless tools run: layout alone would keep the height of one line.
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const column = graph.createNode('FRAME', page, {
      layoutMode: 'VERTICAL',
      width: 200,
      primaryAxisSizing: 'HUG'
    })
    const text = graph.createNode('TEXT', column.id, {
      text: 'A paragraph long enough to wrap across several lines of the column',
      fontSize: 14,
      width: 0,
      textAutoResize: 'HEIGHT',
      layoutAlignSelf: 'STRETCH'
    })
    layoutAuthoredNodes(graph, [column.id])

    const laidOut = graph.getNode(text.id)
    expect(laidOut?.width).toBe(200)
    expect(laidOut?.height).toBeGreaterThan(2 * 14 * 1.4)
    expect(graph.getNode(column.id)?.height).toBe(laidOut?.height)
  })

  test('auto layout places the roots it is given', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const stack = graph.createNode('FRAME', page, {
      layoutMode: 'VERTICAL',
      paddingTop: 24,
      paddingLeft: 24,
      itemSpacing: 16,
      width: 200,
      height: 400
    })
    const first = graph.createNode('FRAME', stack.id, { width: 50, height: 50 })
    const second = graph.createNode('FRAME', stack.id, { width: 50, height: 50 })

    layoutAuthoredNodes(graph, [stack.id])

    expect(graph.getNode(first.id)).toMatchObject({ x: 24, y: 24 })
    expect(graph.getNode(second.id)).toMatchObject({ x: 24, y: 90 })
  })

  test('routes a connector rendered on its own between layers already there', async () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const [left] = await renderJSX(graph, '<Frame x={0} y={0} w={100} h={60} />', {
      parentId: page
    })
    const [right] = await renderJSX(graph, '<Frame x={400} y={0} w={100} h={60} />', {
      parentId: page
    })
    const [connector] = await renderJSX(
      graph,
      `<Connector from={{ id: "${left.id}" }} to={{ id: "${right.id}" }} />`,
      { parentId: page }
    )

    expect(connectorRouteEnds(graph, getNodeOrThrow(graph, connector.id))).toEqual({
      start: { x: 106, y: 30 },
      end: { x: 393.5, y: 30 }
    })
  })

  test('routes an elbow already on the page around a layer rendered in its way', async () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const [left] = await renderJSX(graph, '<Frame x={0} y={0} w={100} h={60} />', {
      parentId: page
    })
    const [right] = await renderJSX(graph, '<Frame x={400} y={0} w={100} h={60} />', {
      parentId: page
    })
    const [connector] = await renderJSX(
      graph,
      `<Connector from={{ id: "${left.id}" }} to={{ id: "${right.id}" }} line="elbowed" />`,
      { parentId: page }
    )
    await renderJSX(graph, '<Rectangle x={200} y={-10} w={60} h={80} />', { parentId: page })

    expect(routeCrosses(graph, connector.id, { x: 200, y: -10, width: 60, height: 80 })).toBe(false)
  })

  test('routes an elbow around an auto layout a render grows into its way', async () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const [left] = await renderJSX(graph, '<Frame x={0} y={0} w={100} h={60} />', {
      parentId: page
    })
    const [right] = await renderJSX(graph, '<Frame x={400} y={0} w={100} h={60} />', {
      parentId: page
    })
    const column = graph.createNode('FRAME', page, {
      x: 200,
      y: -10,
      width: 60,
      height: 10,
      layoutMode: 'VERTICAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'FIXED'
    })
    const [connector] = await renderJSX(
      graph,
      `<Connector from={{ id: "${left.id}" }} to={{ id: "${right.id}" }} line="elbowed" />`,
      { parentId: page }
    )
    await renderJSX(graph, '<Rectangle w={60} h={70} />', { parentId: column.id })

    expect(graph.getNode(column.id)?.height).toBe(70)
    expect(routeCrosses(graph, connector.id, { x: 200, y: -10, width: 60, height: 70 })).toBe(false)
  })
})
