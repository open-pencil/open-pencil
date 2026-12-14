import { expect, test } from 'bun:test'

import { exportCanvasGuides } from '@open-pencil/fig/node-change'
import { UNSET_GUID } from '@open-pencil/kiwi/fig/guid'
import { guideLineInWorld } from '@open-pencil/scene-graph/guides'

import { canvas, graphOf, guid, layer, size } from './fixture'

test('ruler guides use the line direction and local distance, independently of grids', () => {
  const horizontal = { axis: 'X', offset: 0, distance: -2.5, guid: guid(9) }
  const vertical = { axis: 'Y', offset: 0, distance: 18.5, guid: guid(10) }
  const { graph, nodeIds, diagnostics } = graphOf([
    { ...canvas, guides: [horizontal] },
    layer(2, 'FRAME', 1, {
      size,
      transform: { m00: 1, m01: 0, m02: 10, m10: 0, m11: 1, m12: 20 },
      guides: [
        vertical,
        { axis: 'X', distance: 0 },
        { axis: 'Y', offset: 4 },
        { ...vertical, axis: 7 },
        { ...vertical, distance: Infinity },
        { ...vertical, offset: 1 }
      ]
    })
  ])
  const [page] = graph.getPages()
  expect(page.guides).toMatchObject([{ axis: 'y', position: -2.5, figGuid: guid(9) }])
  const [frame] = graph.getChildren(page.id)
  expect(nodeIds.get('0:2')).toBe(frame.id)
  expect(frame.layoutGrids).toEqual([])
  expect(frame.guides).toMatchObject([
    { axis: 'x', position: 18.5, figGuid: guid(10) },
    { axis: 'y', position: 0 }
  ])
  const [guide] = frame.guides
  expect(guideLineInWorld(graph, frame, guide.axis, guide.position)).toEqual({
    start: { x: 28.5, y: 20 },
    end: { x: 28.5, y: 50 }
  })
  expect(diagnostics).toContainEqual({
    kind: 'unsupported-ruler-guide',
    count: 4,
    examples: ['0:2', '0:2', '0:2', '0:2']
  })
})

test('guides with unset GUIDs keep separate identities without exporting the sentinels', () => {
  const { graph, diagnostics } = graphOf([
    {
      ...canvas,
      guides: [
        { axis: 'X', distance: 10, guid: guid(0) },
        { axis: 'Y', distance: 20, guid: guid(0) },
        { axis: 'X', distance: 30, guid: { ...UNSET_GUID } },
        { axis: 'Y', distance: 40, guid: { ...UNSET_GUID } }
      ]
    }
  ])
  const [page] = graph.getPages()
  expect(new Set(page.guides.map((guide) => guide.id)).size).toBe(4)
  expect(exportCanvasGuides(page.guides)).toEqual([
    { axis: 'Y', offset: 10 },
    { axis: 'X', offset: 20 },
    { axis: 'Y', offset: 30 },
    { axis: 'X', offset: 40 }
  ])
  expect(diagnostics).toEqual([])
})

test('loads grid units and color and respects explicit grid visibility and removal', () => {
  const grid = {
    type: 'STRETCH',
    pattern: 'GRID',
    axis: 'X',
    numSections: 5,
    sectionSize: 1,
    gutterSize: 20,
    offset: 0,
    color: { r: 38, g: 191, b: 140, a: 51 }
  }
  const master = layer(2, 'SYMBOL', 1, { size })
  const frame = layer(3, 'FRAME', 2, { size, layoutGrids: [grid, { ...grid, visible: false }] })
  const copy = layer(4, 'INSTANCE', 1, {
    size,
    symbolData: {
      symbolID: guid(2),
      symbolOverrides: [{ guidPath: { guids: [guid(3)] }, layoutGrids: [] }]
    }
  })
  const doc = graphOf([canvas, master, frame, copy])
  const imported = doc.graph.getNode(doc.nodeIds.get('0:3') ?? '')
  expect(imported?.layoutGrids).toMatchObject([
    { ...grid, color: { r: 38 / 255, g: 191 / 255, b: 140 / 255, a: 0.2 }, visible: true },
    { visible: false }
  ])
  const [child] = doc.graph.getChildren(doc.nodeIds.get('0:4') ?? '')
  expect(child.layoutGrids).toEqual([])
})
