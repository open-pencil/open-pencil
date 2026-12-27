import type { Fill, SceneGraph } from '@open-pencil/scene-graph'
import type { Color } from '@open-pencil/scene-graph/primitives'

const TILE = 12
const TARGET = 120
const SOURCES_X = 1200

const BLACK = { r: 0, g: 0, b: 0, a: 1 }
const ACCENT = { r: 0.15, g: 0.4, b: 0.85, a: 1 }

function solid(color: Color): Fill {
  return { type: 'SOLID', color, opacity: 1, visible: true }
}

function patternOf(sourceNodeId: string): Fill {
  return {
    type: 'PATTERN',
    color: BLACK,
    opacity: 1,
    visible: true,
    sourceNodeId,
    patternSpacing: { x: 0, y: 0 },
    patternTileType: 'RECTANGULAR',
    horizontalAlignment: 'START',
    verticalAlignment: 'START'
  }
}

function addSourceBuiltFromChildren(graph: SceneGraph, pageId: string): string {
  const source = graph.createNode('FRAME', pageId, {
    name: 'Source from children',
    x: SOURCES_X,
    y: 0,
    width: TILE,
    height: TILE,
    fills: []
  })
  graph.createNode('RECTANGLE', source.id, {
    x: 2,
    y: 2,
    width: 8,
    height: 4,
    fills: [solid(ACCENT)]
  })
  graph.createNode('ELLIPSE', source.id, {
    x: 4,
    y: 7,
    width: 4,
    height: 4,
    fills: [solid(BLACK)]
  })
  return source.id
}

function addSourceDrawnByStrokes(graph: SceneGraph, pageId: string): string {
  const source = graph.createNode('RECTANGLE', pageId, {
    name: 'Source drawn by strokes',
    x: SOURCES_X,
    y: 40,
    width: TILE,
    height: TILE,
    fills: [],
    strokeWeight: 2,
    strokes: [{ ...solid(ACCENT), weight: 2, align: 'INSIDE' }]
  })
  return source.id
}

function addHiddenSourceWithFill(graph: SceneGraph, pageId: string): string {
  const source = graph.createNode('ELLIPSE', pageId, {
    name: 'Hidden source',
    x: SOURCES_X,
    y: 80,
    width: TILE,
    height: TILE,
    visible: false,
    fills: [solid(BLACK)]
  })
  return source.id
}

export function createPatternFillScene(graph: SceneGraph, pageId: string): void {
  const sources = [
    addSourceBuiltFromChildren(graph, pageId),
    addSourceDrawnByStrokes(graph, pageId),
    addHiddenSourceWithFill(graph, pageId)
  ]
  for (const [index, sourceId] of sources.entries()) {
    graph.createNode('RECTANGLE', pageId, {
      name: `Pattern target ${index}`,
      x: 40 + index * (TARGET + 40),
      y: 40,
      width: TARGET,
      height: TARGET,
      fills: [solid({ r: 1, g: 1, b: 1, a: 1 }), patternOf(sourceId)]
    })
  }
}

/** Patterns whose source is not in the document, as a `.fig` saves one with no source. */
export function createUnsourcedPatternScene(graph: SceneGraph, pageId: string): void {
  // The placeholder grid is light grey on a transparent fill: a dark backdrop makes it plain.
  graph.createNode('RECTANGLE', pageId, {
    name: 'Backdrop',
    x: 20,
    y: 20,
    width: 2 * TARGET + 80,
    height: TARGET + 140,
    fills: [solid({ r: 0.1, g: 0.1, b: 0.12, a: 1 })]
  })
  for (const [index, sourceId] of ['4294967295:4294967295', 'removed:1'].entries()) {
    graph.createNode('RECTANGLE', pageId, {
      name: `Unsourced pattern ${index}`,
      x: 40 + index * (TARGET + 40),
      y: 40,
      width: TARGET,
      height: TARGET,
      fills: [patternOf(sourceId)]
    })
  }
  // A text range's own pattern fill draws the grid too, beside characters in the layer's fill.
  graph.createNode('TEXT', pageId, {
    name: 'Unsourced pattern range',
    x: 40,
    y: TARGET + 60,
    width: 2 * TARGET + 40,
    height: 80,
    text: 'MM MM',
    fontFamily: 'Inter',
    fontWeight: 900,
    fontSize: 72,
    fills: [solid({ r: 1, g: 1, b: 1, a: 1 })],
    styleRuns: [{ start: 3, length: 2, style: { fills: [patternOf('4294967295:4294967295')] } }]
  })
}
