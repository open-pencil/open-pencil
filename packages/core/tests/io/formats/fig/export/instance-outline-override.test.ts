import { expect, test } from 'bun:test'

import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { renderNodesToSVG } from '@open-pencil/core/io/formats/svg'
import { materializeDocument, parseFigBuffer } from '@open-pencil/fig'
import { encodePathCommandsBlob } from '@open-pencil/fig/node-change'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type VectorNetwork } from '@open-pencil/scene-graph'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import { expectDefined } from '@open-pencil/test-support/assert'

const BLACK = { r: 0, g: 0, b: 0, a: 1 }

const SQUARE = [
  [0, 0],
  [20, 0],
  [20, 20],
  [0, 20]
] as const
const DIAMOND = [
  [10, 0],
  [20, 10],
  [10, 20],
  [0, 10]
] as const
/** The component's stroke outline around `DIAMOND`, as a 2px stroke draws it. */
const DIAMOND_STROKE = [
  [10, -1],
  [21, 10],
  [10, 21],
  [-1, 10]
] as const

/** A closed outline through `points`; the encoder flips y, as glyph outlines are y-up. */
function outline(points: readonly (readonly [number, number])[]) {
  const commandsBlob = encodePathCommandsBlob([
    ...points.map(([x, y], index) => ({
      type: index === 0 ? ('M' as const) : ('L' as const),
      x,
      y: -y
    })),
    { type: 'Z' as const }
  ])
  return [{ windingRule: 'NONZERO' as const, commandsBlob }]
}

/** A closed straight-edged path through `points`. */
function network(points: readonly (readonly [number, number])[]): VectorNetwork {
  return {
    vertices: points.map(([x, y]) => ({ x, y })),
    segments: points.map((_, index) => ({
      start: index,
      end: (index + 1) % points.length,
      tangentStart: { x: 0, y: 0 },
      tangentEnd: { x: 0, y: 0 }
    })),
    regions: [{ windingRule: 'NONZERO', loops: [points.map((_, index) => index)] }]
  }
}

async function save(graph: SceneGraph) {
  await initCodec()
  const bytes = await exportFigFile(graph)
  return parseFigBuffer(bytes.slice().buffer as ArrayBuffer)
}

function open({ nodeChanges, blobs }: Awaited<ReturnType<typeof save>>): SceneGraph {
  return materializeDocument(nodeChanges, blobs, { derivedBounds: true }).graph
}

function instanceOf(graph: SceneGraph) {
  return expectDefined([...graph.nodes.values()].find((node) => node.type === 'INSTANCE'))
}

function instanceLayerOf(graph: SceneGraph) {
  return expectDefined(graph.getChildren(instanceOf(graph).id)[0])
}

async function reopenedInstanceSVG(graph: SceneGraph): Promise<string> {
  const reopened = open(await save(graph))
  const page = expectDefined(reopened.getPages()[0])
  return expectDefined(renderNodesToSVG(reopened, page.id, [instanceOf(reopened).id]))
}

/** The layer inside the instance an instance of `id` holds first. */
function nestedLayerOf(graph: SceneGraph, id: string) {
  return expectDefined(graph.getChildren(expectDefined(graph.getChildren(id)[0]).id)[0])
}

/** The instance on the page that holds an instance of its own. */
function placedOuterInstanceOf(graph: SceneGraph) {
  return expectDefined(
    graph
      .getChildren(expectDefined(graph.getPages()[0]).id)
      .find(
        (node) =>
          node.type === 'INSTANCE' &&
          graph.getChildren(node.id).some((child) => child.type === 'INSTANCE')
      )
  )
}

/** A square component holding one outlined vector, and an instance of it. */
function squareComponentWithInstance() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const component = graph.createNode('COMPONENT', page.id, { width: 20, height: 20 })
  const vector = graph.createNode('VECTOR', component.id, {
    width: 20,
    height: 20,
    vectorNetwork: network(SQUARE),
    fills: [{ type: 'SOLID', color: BLACK, opacity: 1, visible: true }],
    strokes: [
      { type: 'SOLID', color: BLACK, opacity: 1, visible: true, weight: 2, align: 'CENTER' }
    ],
    strokeWeight: 2,
    fillGeometry: outline(SQUARE),
    strokeGeometry: outline(SQUARE)
  })
  const instance = expectDefined(graph.createInstance(component.id, page.id, { x: 40 }))
  return { graph, page, component, vector, instance }
}

test('a stroke an instance overrides is drawn from the path after the component is reshaped', async () => {
  const { graph, page, component, vector, instance } = squareComponentWithInstance()
  const [layer] = graph.getChildren(instance.id)
  graph.updateNode(layer.id, { strokeWeight: 6 })
  recordInstanceOverride(graph, layer.id, ['strokeWeight'])
  // The component's path changes: its own stroke outline is drawn at its own weight, so the copy,
  // which strokes differently, drops it and draws its stroke from the new path.
  graph.updateNode(vector.id, {
    vectorNetwork: network(DIAMOND),
    fillGeometry: outline(DIAMOND),
    strokeGeometry: outline(DIAMOND_STROKE)
  })
  graph.syncInstances(component.id)
  expect(renderNodesToSVG(graph, page.id, [instance.id])).toContain('stroke-width="6"')

  const svg = await reopenedInstanceSVG(graph)

  expect(svg).toContain('stroke-width="6"')
  expect(svg).not.toContain('M10 -1L21 10L10 21L-1 10Z')
})

test('an instance layer still takes its component outlines when it has none of its own', async () => {
  const { graph } = squareComponentWithInstance()

  const svg = await reopenedInstanceSVG(open(await save(graph)))

  expect(svg).toContain('M0 0L20 0L20 20L0 20Z')
})

test('an outline an edit clears stays cleared after saving and reopening', async () => {
  // Reopened, the instance record holds the outlines saved for its layer.
  const opened = open(await save(squareComponentWithInstance().graph))
  opened.updateNode(instanceLayerOf(opened).id, { fillGeometry: [], strokeGeometry: [] })

  const layer = instanceLayerOf(open(await save(opened)))

  expect(layer.fillGeometry).toHaveLength(0)
  expect(layer.strokeGeometry).toHaveLength(0)
})

test('an outline cleared in a nested instance stays cleared after saving and reopening', async () => {
  const { graph, page, instance } = squareComponentWithInstance()
  const outer = graph.createNode('COMPONENT', page.id, { y: 60, width: 20, height: 20 })
  const nested = expectDefined(graph.createInstance(expectDefined(instance.componentId), outer.id))
  // Cleared inside the enclosing component, so the copy the reader rebuilds has no outline.
  const [nestedLayer] = graph.getChildren(nested.id)
  graph.updateNode(nestedLayer.id, { fillGeometry: [], strokeGeometry: [] })
  const placed = expectDefined(graph.createInstance(outer.id, page.id, { y: 120 }))
  expect(nestedLayerOf(graph, placed.id).fillGeometry).toHaveLength(0)

  const reopened = open(await save(graph))
  const reopenedPlaced = placedOuterInstanceOf(reopened)
  const layer = nestedLayerOf(reopened, reopenedPlaced.id)

  expect(layer.fillGeometry).toHaveLength(0)
  expect(layer.strokeGeometry).toHaveLength(0)
})

test('an outline cleared on a nested instance layer the enclosing component reshaped stays cleared', async () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const inner = graph.createNode('COMPONENT', page.id, { width: 20, height: 20 })
  graph.createNode('VECTOR', inner.id, {
    width: 20,
    height: 20,
    fills: [{ type: 'SOLID', color: BLACK, opacity: 1, visible: true }]
  })
  const outer = graph.createNode('COMPONENT', page.id, { y: 60, width: 20, height: 20 })
  const nested = expectDefined(graph.createInstance(inner.id, outer.id))
  // The enclosing component gives its copy an outline the inner component's layer lacks.
  graph.updateNode(expectDefined(graph.getChildren(nested.id)[0]).id, {
    fillGeometry: outline(DIAMOND)
  })
  const placed = expectDefined(graph.createInstance(outer.id, page.id, { y: 120 }))
  expect(nestedLayerOf(graph, placed.id).fillGeometry).toHaveLength(1)
  graph.updateNode(nestedLayerOf(graph, placed.id).id, { fillGeometry: [] })

  const reopened = open(await save(graph))
  const reopenedPlaced = placedOuterInstanceOf(reopened)

  expect(nestedLayerOf(reopened, reopenedPlaced.id).fillGeometry).toHaveLength(0)
})
