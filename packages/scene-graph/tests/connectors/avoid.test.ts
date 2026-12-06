import { describe, expect, test } from 'bun:test'

import { SceneGraph, type ConnectorMagnet } from '@open-pencil/scene-graph'
import {
  boundEndpoint,
  connectorRoute,
  connectorsAffectedBy,
  createConnector,
  freeEndpoint,
  routeConnector,
  type ConnectorPiece,
  type ConnectorRouteEnd
} from '@open-pencil/scene-graph/connectors'
import type { Rect } from '@open-pencil/scene-graph/primitives'

type Box = [number, number, number, number]

function rect([x, y, width, height]: Box): Rect {
  return { x, y, width, height }
}

function boxEnd(box: Box, magnet: ConnectorMagnet = 'AUTO'): ConnectorRouteEnd {
  return { box: rect(box), point: { x: 0, y: 0 }, magnet, cap: 'NONE', outline: 0 }
}

function pointEnd(x: number, y: number): ConnectorRouteEnd {
  return { box: null, point: { x, y }, magnet: 'NONE', cap: 'NONE', outline: 0 }
}

function elbow(start: ConnectorRouteEnd, end: ConnectorRouteEnd, obstacles: Box[] = []) {
  return routeConnector('ELBOWED', start, end, 1, undefined, obstacles.map(rect))
}

/** Whether a straight run passes through a box's inside; running along its edge does not. */
function crosses({ from, to }: ConnectorPiece, box: Box): boolean {
  const [x, y, width, height] = box
  return (
    Math.max(from.x, to.x) > x &&
    Math.min(from.x, to.x) < x + width &&
    Math.max(from.y, to.y) > y &&
    Math.min(from.y, to.y) < y + height
  )
}

function expectClear(pieces: ConnectorPiece[], boxes: Box[]) {
  expect(pieces.length).toBeGreaterThan(0)
  for (const piece of pieces) {
    expect(piece.from.x === piece.to.x || piece.from.y === piece.to.y).toBe(true)
    for (const box of boxes) expect(crosses(piece, box)).toBe(false)
  }
}

function turns(pieces: ConnectorPiece[]): number {
  return pieces.length - 1
}

/** The issue's example (#2544): a tall box between two boxes on different rows. */
const START: Box = [40, 40, 120, 60]
const OBSTACLE: Box = [250, 20, 200, 300]
const END: Box = [540, 260, 120, 60]

describe('elbows around other layers', () => {
  test('goes around a layer between its ends', () => {
    expect(elbow(boxEnd(START), boxEnd(END)).some((piece) => crosses(piece, OBSTACLE))).toBe(true)
    const pieces = elbow(boxEnd(START), boxEnd(END), [OBSTACLE])
    expectClear(pieces, [OBSTACLE, START, END])
    expect(turns(pieces)).toBeLessThanOrEqual(3)
  })

  test('keeps 20px from a layer it goes round where there is room', () => {
    const a: Box = [40, 60, 120, 60]
    const b: Box = [540, 200, 120, 60]
    const wall: Box = [260, 30, 160, 240]
    const pieces = elbow(boxEnd(a), boxEnd(b), [wall])
    expectClear(pieces, [wall, a, b])
    // Below the wall rather than on B's own clearance line, 10px under it.
    const under = pieces.find((piece) => piece.from.y === piece.to.y && piece.from.y > 270)
    expect(under?.from.y).toBe(290)
  })

  test('a route that only runs along the edge of a layer goes round it too', () => {
    const a: Box = [0, 0, 100, 60]
    const b: Box = [400, 0, 100, 60]
    const above: Box = [200, -40, 60, 70]
    const usual = elbow(boxEnd(a), boxEnd(b))
    expect(usual.every((piece) => piece.from.y === 30)).toBe(true)
    const pieces = elbow(boxEnd(a), boxEnd(b), [above])
    expect(pieces).not.toEqual(usual)
    expectClear(pieces, [above, a, b])
  })

  test('keeps its usual route when nothing is in the way', () => {
    const usual = elbow(boxEnd(START), boxEnd(END))
    expect(elbow(boxEnd(START), boxEnd(END), [[250, 400, 200, 100]])).toEqual(usual)
    // A layer the route runs past without entering does not move it either.
    expect(elbow(boxEnd(START), boxEnd(END), [[0, 200, 100, 200]])).toEqual(usual)
  })

  test('goes round a layer on the straight line between two ends in a row', () => {
    const a: Box = [0, 0, 100, 60]
    const b: Box = [400, 0, 100, 60]
    const between: Box = [200, -10, 60, 80]
    const pieces = elbow(boxEnd(a), boxEnd(b), [between])
    expectClear(pieces, [between, a, b])
    expect(turns(pieces)).toBe(2)
  })

  test('runs through a gap in a wall, midway between its two halves', () => {
    const a: Box = [0, 100, 100, 60]
    const b: Box = [500, 100, 100, 60]
    const wall: Box[] = [
      [250, -200, 40, 350],
      [250, 210, 40, 300]
    ]
    const pieces = elbow(boxEnd(a), boxEnd(b), wall)
    expectClear(pieces, [...wall, a, b])
    const through = pieces.find((piece) => piece.from.x <= 250 && piece.to.x >= 290)
    expect(through?.from.y).toBeGreaterThanOrEqual(150 + 8)
    expect(through?.from.y).toBeLessThanOrEqual(210 - 8)
  })

  test('goes round a wall whose gap is too narrow to pass', () => {
    const a: Box = [0, 100, 100, 60]
    const b: Box = [500, 100, 100, 60]
    // A 10px gap, just below the line between the ends.
    const wall: Box[] = [
      [250, 0, 40, 140],
      [250, 150, 40, 110]
    ]
    const pieces = elbow(boxEnd(a), boxEnd(b), wall)
    expectClear(pieces, [...wall, a, b])
    // It runs above or below the wall rather than through the gap.
    expect(pieces.some((piece) => piece.from.y < 0 || piece.from.y > 260)).toBe(true)
  })

  test('a flow chart edge back from the bottom row goes round the row above', () => {
    const top: Box[] = [0, 220, 440].map((x) => [x, 0, 140, 60])
    const bottom: Box[] = [0, 220, 440].map((x) => [x, 160, 140, 60])
    // From the last box on the bottom row back to the first on the top row.
    const from = bottom[2]
    const to = top[0]
    const others = [top[1], top[2], bottom[0], bottom[1]]
    expect(elbow(boxEnd(from), boxEnd(to)).some((p) => others.some((b) => crosses(p, b)))).toBe(
      true
    )
    const pieces = elbow(boxEnd(from), boxEnd(to), others)
    expectClear(pieces, [...others, from, to])
  })

  test('a free end is reached around a layer in the way', () => {
    const pieces = elbow(boxEnd(START), pointEnd(600, 70), [OBSTACLE])
    expectClear(pieces, [OBSTACLE, START])
    expect(pieces.at(-1)?.to).toEqual({ x: 600, y: 70 })
  })

  test('keeps its usual route when no route avoids the layers', () => {
    const a: Box = [0, 0, 100, 60]
    const b: Box = [400, 0, 100, 60]
    // A ring round the end, touching it on every side.
    const ring: Box[] = [
      [380, -20, 140, 20],
      [380, 60, 140, 20],
      [380, 0, 20, 60],
      [500, 0, 20, 60]
    ]
    expect(elbow(boxEnd(a), boxEnd(b), ring)).toEqual(elbow(boxEnd(a), boxEnd(b)))
  })

  test('ends fixed to sides leave and arrive by those sides', () => {
    const pieces = elbow(boxEnd(START, 'RIGHT'), boxEnd(END, 'LEFT'), [OBSTACLE])
    expectClear(pieces, [OBSTACLE, START, END])
    const first = pieces[0]
    const last = pieces.at(-1)
    expect(first.from.x).toBeGreaterThanOrEqual(160)
    expect(first.to.x).toBeGreaterThan(first.from.x)
    expect(last && last.to.x > last.from.x && last.to.x <= 540).toBe(true)
  })

  test('reaches an end inside a U by its open side', () => {
    const top: Box = [240, 20, 120, 60]
    const inside: Box = [240, 240, 120, 60]
    const u: Box[] = [
      [160, 140, 30, 240],
      [410, 140, 30, 240],
      [160, 140, 280, 30]
    ]
    const pieces = elbow(boxEnd(top), boxEnd(inside), u)
    expectClear(pieces, [...u, top, inside])
    // It arrives from below, the U's open side.
    const last = pieces.at(-1)
    expect(last && last.from.y > last.to.y && last.to.y >= 300).toBe(true)
  })

  test('crosses a 20 by 20 grid of layers corner to corner', () => {
    const grid: Box[] = []
    for (let row = 0; row < 20; row++) {
      for (let column = 0; column < 20; column++) grid.push([column * 160, row * 120, 100, 60])
    }
    const others = grid.slice(1, -1)
    const pieces = elbow(boxEnd(grid[0]), boxEnd(grid[399]), others)
    expectClear(pieces, grid)
    expect(turns(pieces)).toBeLessThanOrEqual(4)
  })

  test('crosses a grid of layers through its gaps', () => {
    const grid: Box[] = []
    for (let row = 0; row < 6; row++) {
      for (let column = 0; column < 6; column++) grid.push([column * 160, row * 120, 100, 60])
    }
    const from = grid[0]
    const to = grid[35]
    const others = grid.filter((box) => box !== from && box !== to)
    const pieces = elbow(boxEnd(from), boxEnd(to), others)
    expectClear(pieces, [...others, from, to])
    expect(turns(pieces)).toBeLessThanOrEqual(4)
  })

  test('passes a gap with an end edge inside it, and one just wide enough', () => {
    // The start's bottom edge, at 160, falls inside the 20px gap between the wall's halves.
    for (const [top, bottom] of [
      [150, 170],
      [150, 166]
    ]) {
      const a: Box = [0, 100, 100, 60]
      const b: Box = [500, 100, 100, 60]
      const wall: Box[] = [
        [250, -200, 40, top + 200],
        [250, bottom, 40, 300]
      ]
      const pieces = elbow(boxEnd(a), boxEnd(b), wall)
      expectClear(pieces, [...wall, a, b])
      const through = pieces.find((piece) => piece.from.x <= 250 && piece.to.x >= 290)
      expect(through?.from.y).toBeGreaterThanOrEqual(top + 8)
      expect(through?.from.y).toBeLessThanOrEqual(bottom - 8)
    }
  })

  test('leaves by another side when a layer sits right against the usual one', () => {
    const a: Box = [0, 0, 100, 60]
    const b: Box = [400, 0, 100, 60]
    const close: Box = [105, 10, 25, 40]
    const pieces = elbow(boxEnd(a), boxEnd(b), [close])
    expectClear(pieces, [close, a, b])
    expect(pieces[0].from.x).toBe(50)
  })

  test('a thick line with an arrow starts clear of a layer close ahead', () => {
    const arrow = (box: Box): ConnectorRouteEnd => ({
      ...boxEnd(box, 'AUTO_HORIZONTAL'),
      cap: 'ARROW_LINES'
    })
    const a: Box = [0, 0, 100, 60]
    const b: Box = [400, 0, 100, 60]
    const close: Box = [110, 10, 30, 40]
    const pieces = routeConnector('ELBOWED', arrow(a), arrow(b), 8, undefined, [rect(close)])
    expectClear(pieces, [close, a, b])
    // No run doubles back on the one before it.
    for (const [n, piece] of pieces.entries()) {
      const before = pieces.at(n - 1)
      if (n === 0 || !before) continue
      const turn =
        (piece.to.x - piece.from.x) * (before.to.x - before.from.x) +
        (piece.to.y - piece.from.y) * (before.to.y - before.from.y)
      expect(turn).toBeGreaterThanOrEqual(0)
    }
  })

  test('keeps its usual route past a grid too large to search', () => {
    const stairs: Box[] = []
    for (let n = 0; n < 1200; n++) stairs.push([120 + n * 7, -400 + n * 3, 5, 900])
    const a: Box = [0, 0, 100, 60]
    const b: Box = [9000, 0, 100, 60]
    expect(elbow(boxEnd(a), boxEnd(b), stairs)).toEqual(elbow(boxEnd(a), boxEnd(b)))
  })
})

function diagram() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const frame = (box: Box, parentId = page) => {
    const [x, y, width, height] = box
    return graph.createNode('FRAME', parentId, { x, y, width, height })
  }
  const start = frame(START)
  const obstacle = frame(OBSTACLE)
  const end = frame(END)
  const connect = (lineType: 'ELBOWED' | 'STRAIGHT' | 'CURVED' = 'ELBOWED') =>
    createConnector(graph, page, {
      start: boundEndpoint(start.id),
      end: boundEndpoint(end.id),
      lineType
    })
  return { graph, page, frame, start, obstacle, end, connect }
}

function routeOf(graph: SceneGraph, id: string) {
  const node = graph.getNode(id)
  const route = node ? connectorRoute(graph, node) : null
  if (!route) throw new Error('no route')
  return route.pieces
}

describe('connector layout around sibling layers', () => {
  test('a curve to a free end reports the side it arrives by', () => {
    const { graph, page, start } = diagram()
    const curve = createConnector(graph, page, {
      start: boundEndpoint(start.id),
      end: freeEndpoint(400, 400),
      lineType: 'CURVED'
    })
    const route = connectorRoute(graph, curve)
    const opposite = { TOP: 'BOTTOM', BOTTOM: 'TOP', LEFT: 'RIGHT', RIGHT: 'LEFT' } as const
    expect(route?.sides[1]).toBe(opposite[route?.sides[0] ?? 'TOP'])
  })

  test('an elbow goes around a sibling layer between its ends', () => {
    const { graph, connect } = diagram()
    expectClear(routeOf(graph, connect().id), [OBSTACLE])
  })

  test('a background behind both ends and the layers the ends sit in are not in the way', () => {
    const { graph, page, frame, start, end } = diagram()
    frame([0, 0, 700, 360])
    const card = frame([500, 240, 200, 100])
    graph.reparentNode(end.id, card.id)
    const connector = createConnector(graph, page, {
      start: boundEndpoint(start.id),
      end: boundEndpoint(end.id)
    })
    expectClear(routeOf(graph, connector.id), [OBSTACLE])
  })

  test('moving a sibling layer reroutes an elbow that routes itself, and only such elbows', () => {
    const { graph, obstacle, connect } = diagram()
    const elbowLine = connect()
    connect('STRAIGHT')
    const affected = connectorsAffectedBy(graph, new Set([obstacle.id])).map((node) => node.id)
    expect(affected).toEqual([elbowLine.id])
    graph.updateNode(obstacle.id, { y: 400 })
    const clear = diagram()
    clear.graph.updateNode(clear.obstacle.id, { visible: false })
    expect(routeOf(graph, elbowLine.id)).toEqual(routeOf(clear.graph, clear.connect().id))
  })

  test('an elbow dragged into place keeps its segments, and straight and curved lines go straight', () => {
    const { graph, connect } = diagram()
    const dragged = connect()
    graph.updateNode(dragged.id, {
      connectorControlPoints: [{ position: { x: 200, y: 0 }, direction: 'VERTICAL' }]
    })
    expect(routeOf(graph, dragged.id).some((piece) => crosses(piece, OBSTACLE))).toBe(true)
    const clear = diagram()
    clear.graph.updateNode(clear.obstacle.id, { visible: false })
    for (const lineType of ['STRAIGHT', 'CURVED'] as const) {
      expect(routeOf(graph, connect(lineType).id)).toEqual(
        routeOf(clear.graph, clear.connect(lineType).id)
      )
    }
  })

  test('a free end on the far side of a layer', () => {
    const { graph, page, start } = diagram()
    const connector = createConnector(graph, page, {
      start: boundEndpoint(start.id),
      end: freeEndpoint(600, 70)
    })
    expectClear(routeOf(graph, connector.id), [OBSTACLE])
  })
})
