import { beforeAll, describe, expect, test } from 'bun:test'

import type { ConnectorStrokeCap } from '@figma/plugin-typings/plugin-api-standalone'
import { pick } from 'es-toolkit'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { SceneGraph } from '@open-pencil/scene-graph'
import { connectorSublayers } from '@open-pencil/scene-graph/connectors'
import { getParentWorldMatrix } from '@open-pencil/scene-graph/coordinate'
import Matrix from '@open-pencil/scene-graph/matrix'
import { getNodeOrThrow } from '@open-pencil/test-support/assert'
import { registerTestFont } from '@open-pencil/test-support/fonts/bundled'

beforeAll(async () => {
  await registerTestFont()
  await new FigmaAPI(new SceneGraph()).loadFontAsync({ family: 'Inter', style: 'Medium' })
})

function setup() {
  const graph = new SceneGraph()
  const api = new FigmaAPI(graph)
  const a = api.createRectangle()
  a.resize(100, 100)
  a.x = 0
  a.y = 0
  const b = api.createRectangle()
  b.resize(100, 100)
  b.x = 400
  b.y = 200
  return { graph, api, a, b }
}

// Values recorded from `figma.createConnector()` in FigJam desktop on 2026-10-15.
describe('ConnectorNode', () => {
  test('a new connector runs free from the page origin with an arrow at its end', () => {
    const { api } = setup()
    const connector = api.createConnector()
    const page = api.currentPage.id
    expect({
      name: connector.name,
      x: connector.x,
      y: connector.y,
      width: connector.width,
      height: connector.height,
      lineType: connector.connectorLineType,
      start: connector.connectorStart,
      end: connector.connectorEnd,
      startCap: connector.connectorStartStrokeCap,
      endCap: connector.connectorEndStrokeCap,
      strokeWeight: connector.strokeWeight,
      color:
        connector.strokes[0]?.type === 'SOLID' && pick(connector.strokes[0].color, ['r', 'g', 'b']),
      text: connector.text.characters
    }).toEqual({
      name: 'Connector line',
      x: 0,
      y: 0,
      width: 200,
      height: 0,
      lineType: 'ELBOWED',
      start: { endpointNodeId: page, position: { x: 0, y: 0 } },
      end: { endpointNodeId: page, position: { x: 200, y: 0 } },
      startCap: 'NONE',
      endCap: 'ARROW_LINES',
      strokeWeight: 4,
      color: { r: 117 / 255, g: 117 / 255, b: 117 / 255 },
      text: ''
    })
  })

  test('ends bound to layers report their magnets and route between them', () => {
    const { api, a, b } = setup()
    const connector = api.createConnector()
    connector.connectorStart = { endpointNodeId: a.id, magnet: 'AUTO' }
    connector.connectorEnd = { endpointNodeId: b.id, magnet: 'RIGHT' }
    expect(connector.connectorStart).toEqual({ endpointNodeId: a.id, magnet: 'AUTO' })
    expect(connector.connectorEnd).toEqual({ endpointNodeId: b.id, magnet: 'RIGHT' })
    // Figma's FigJam shapes keep 2 px further off for their stroke: 108 and 440 there.
    expect([connector.x, connector.y, connector.width, connector.height]).toEqual([
      106, 50, 442, 200
    ])

    connector.connectorEnd = { endpointNodeId: b.id, position: { x: 10, y: 20 } }
    expect(connector.connectorEnd).toEqual({ endpointNodeId: b.id, position: { x: 10, y: 20 } })

    a.x = 100
    expect(connector.x).toBe(206)
  })

  test('an end FigJam pinned to a point of a section reports the magnet as EDGE', () => {
    const { graph, api, a } = setup()
    const connector = api.createConnector()
    const section = api.createSection()
    graph.updateNode(connector.id, {
      connectorEnd: { nodeId: section.id, magnet: 'ABSOLUTE', position: { x: 40, y: 258 } }
    })
    connector.connectorStart = { endpointNodeId: a.id, magnet: 'AUTO' }
    // Figma's plugin typings leave `EDGE` out, though Figma reports it.
    const end: unknown = connector.connectorEnd
    expect(end).toEqual({ endpointNodeId: section.id, magnet: 'EDGE' })
  })

  test('a straight connector attaches by centres and refuses side magnets', () => {
    const { api, a } = setup()
    const connector = api.createConnector()
    connector.connectorStart = { endpointNodeId: a.id, magnet: 'AUTO' }
    connector.connectorLineType = 'STRAIGHT'
    expect(connector.connectorStart).toEqual({ endpointNodeId: a.id, magnet: 'CENTER' })
    expect(() => {
      connector.connectorStart = { endpointNodeId: a.id, magnet: 'TOP' }
    }).toThrow(
      'in set_connectorStart: Straight connector endpoints may only use the CENTER or NONE magnets.'
    )
  })

  test('refuses unknown layers and caps a connector cannot take', () => {
    const { api } = setup()
    const connector = api.createConnector()
    expect(() => {
      connector.connectorStart = { endpointNodeId: 'nope', magnet: 'AUTO' }
    }).toThrow('in set_connectorStart: Invalid endpointNodeId')
    expect(() => {
      connector.connectorStartStrokeCap = 'ROUND' as ConnectorStrokeCap
    }).toThrow(
      'in set_connectorStartStrokeCap: Property "connectorStartStrokeCap" failed validation'
    )
    connector.connectorStartStrokeCap = 'DIAMOND_FILLED'
    expect(connector.connectorStartStrokeCap).toBe('DIAMOND_FILLED')
    expect(() => {
      connector.connectorLineType = 'ARC' as 'STRAIGHT'
    }).toThrow('in set_connectorLineType: Property "connectorLineType" failed validation')
    expect(connector.connectorLineType).toBe('ELBOWED')
  })

  test('stroke alignment and joins style the line, as the other stroke fields do', () => {
    const { graph, api } = setup()
    const connector = api.createConnector()
    connector.strokeAlign = 'INSIDE'
    connector.strokeJoin = 'BEVEL'
    const line = connectorSublayers(graph, getNodeOrThrow(graph, connector.id))?.line
    expect(line?.strokes[0]).toMatchObject({ align: 'INSIDE', join: 'BEVEL' })
    expect([connector.strokeAlign, connector.strokeJoin]).toEqual(['INSIDE', 'BEVEL'])
  })

  test('the label is its text and is laid on its plate', () => {
    const { graph, api } = setup()
    const connector = api.createConnector()
    connector.text.characters = 'Label'
    expect(connector.text.characters).toBe('Label')
    // Reading geometry routes the edit, as it lays out any other.
    const labelHeight = connector.text.height
    const node = graph.getNode(connector.id)
    const plate = node && connectorSublayers(graph, node)?.labelBackground
    expect([plate?.height, plate?.visible]).toEqual([labelHeight + 17, true])
  })

  test('its stroke lives on its line, as Figma presents it', () => {
    const { api } = setup()
    const connector = api.createConnector()
    connector.strokeWeight = 8
    connector.dashPattern = [10, 6]
    expect([connector.strokeWeight, connector.dashPattern]).toEqual([8, [10, 6]])
  })

  test('removing a layer it joins removes the connector, as Figma does', () => {
    const { api, a } = setup()
    const connector = api.createConnector()
    connector.connectorStart = { endpointNodeId: a.id, magnet: 'AUTO' }
    a.remove()
    expect(connector.removed).toBe(true)
  })

  test('appended to a frame, it keeps its position there and its free ends with it', () => {
    const { graph, api } = setup()
    const frame = api.createFrame()
    frame.x = 300
    frame.y = 200
    const connector = api.createConnector()
    connector.connectorStart = { endpointNodeId: api.currentPage.id, position: { x: 10, y: 20 } }
    connector.connectorEnd = { endpointNodeId: api.currentPage.id, position: { x: 110, y: 20 } }
    const { x, y } = connector
    frame.appendChild(connector)
    expect([connector.x, connector.y]).toEqual([x, y])
    const ends = pick(getNodeOrThrow(graph, connector.id), ['connectorStart', 'connectorEnd'])
    expect(ends).toMatchObject({
      connectorStart: { position: { x: 10, y: 20 } },
      connectorEnd: { position: { x: 110, y: 20 } }
    })
  })

  test('appended to a rotated group, its free ends turn with it', () => {
    const { graph, api, a } = setup()
    const group = api.group([a], api.currentPage)
    group.rotation = 90
    const connector = api.createConnector()
    const page = api.currentPage.id
    connector.connectorStart = { endpointNodeId: page, position: { x: 10, y: 20 } }
    connector.connectorEnd = { endpointNodeId: page, position: { x: 110, y: 20 } }
    const node = getNodeOrThrow(graph, connector.id)
    const onPage = () =>
      [node.connectorStart, node.connectorEnd].map((end) => {
        const parent = graph.getNode(node.parentId ?? '')
        const at = Matrix.mapPoint(
          getParentWorldMatrix(parent, graph),
          end?.position ?? { x: 0, y: 0 }
        )
        return [Math.round(at.x), Math.round(at.y)]
      })
    const before = onPage()
    group.appendChild(connector)
    expect(node.parentId).toBe(group.id)
    expect(onPage()).toEqual(before)
  })

  test("inside an instance, it reports the instance's layers as its ends", () => {
    const { api, a, b } = setup()
    const component = api.createComponent()
    component.resize(600, 400)
    component.appendChild(a)
    component.appendChild(b)
    const connector = api.createConnector()
    component.appendChild(connector)
    connector.connectorStart = { endpointNodeId: a.id, magnet: 'AUTO' }
    connector.connectorEnd = { endpointNodeId: b.id, magnet: 'AUTO' }
    const [aCopy, bCopy, copy] = component.createInstance().children
    if (copy.type !== 'CONNECTOR') throw new Error('Expected a connector')
    expect(copy.connectorStart).toEqual({ endpointNodeId: aCopy.id, magnet: 'AUTO' })
    expect(copy.connectorEnd).toEqual({ endpointNodeId: bCopy.id, magnet: 'AUTO' })
  })
})
