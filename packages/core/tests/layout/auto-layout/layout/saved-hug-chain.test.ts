import { afterEach, describe, expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'

import { computeAllLayouts } from '#core/layout'
import { setTextMeasurer } from '#core/layout/text/measurement'

const CHAIN_DEPTH = 6

function savedHugChain() {
  const graph = new SceneGraph()
  let parentId = graph.getPages()[0].id
  const frames: string[] = []
  for (let depth = 0; depth < CHAIN_DEPTH; depth++) {
    const frame = graph.createNode('FRAME', parentId, {
      layoutMode: depth % 2 === 0 ? 'VERTICAL' : 'HORIZONTAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'HUG',
      paddingLeft: 4,
      paddingTop: 4,
      width: 120,
      height: 40,
      derivedLayout: { x: 0, y: 0, width: 120, height: 40 }
    })
    frames.push(frame.id)
    parentId = frame.id
  }
  const label = graph.createNode('TEXT', parentId, {
    text: 'Label',
    textAutoResize: 'WIDTH_AND_HEIGHT',
    width: 40,
    height: 10
  })
  return { graph, frames, label }
}

describe('a chain of hug frames with saved sizes', () => {
  afterEach(() => setTextMeasurer(null))

  test('measures the innermost text once however deep the chain is', () => {
    const { graph } = savedHugChain()
    let measured = 0
    setTextMeasurer(() => {
      measured++
      return { width: 40, height: 10 }
    })

    computeAllLayouts(graph)

    expect(measured).toBe(1)
  })

  test('keeps the sizes and places each frame saved', () => {
    setTextMeasurer(() => ({ width: 40, height: 10 }))
    const { graph, frames, label } = savedHugChain()

    computeAllLayouts(graph)

    for (const id of frames) {
      expect(graph.getNode(id)).toMatchObject({ x: 0, y: 0, width: 120, height: 40 })
    }
    expect(graph.getNode(label.id)).toMatchObject({ x: 4, y: 4, width: 40, height: 10 })
  })
})

const CHAR_WIDTH = 7
const LINE_HEIGHT = 12

function wrapAtMaxWidth(node: SceneNode, maxWidth?: number) {
  const width = (node.text ?? '').length * CHAR_WIDTH
  if (maxWidth !== undefined && maxWidth > 0 && width > maxWidth) {
    return { width: maxWidth, height: Math.ceil(width / maxWidth) * LINE_HEIGHT }
  }
  return { width, height: LINE_HEIGHT }
}

function figSource(graph: SceneGraph, id: number) {
  return { source: { ...graph.getPages()[0].source, format: 'fig' as const, id: `1:${id}` } }
}

type LayoutRun = (graph: SceneGraph, layOut: () => void) => void

const runs: [string, LayoutRun][] = [
  ['', (_graph, layOut) => layOut()],
  [' in a preview', (graph, layOut) => graph.runPreviewUpdates(layOut)]
]

describe.each(runs)('a frame its first layout left unsettled%s', (_name, run) => {
  afterEach(() => setTextMeasurer(null))

  test('wraps fill text in a capped hug frame in a grid cell', () => {
    setTextMeasurer(wrapAtMaxWidth)
    const graph = new SceneGraph()
    const grid = graph.createNode('FRAME', graph.getPages()[0].id, {
      layoutMode: 'GRID',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'HUG',
      width: 200,
      height: 100,
      gridTemplateColumns: [
        { sizing: 'FR', value: 1 },
        { sizing: 'FR', value: 1 }
      ],
      gridTemplateRows: [{ sizing: 'FR', value: 1 }]
    })
    const card = graph.createNode('FRAME', grid.id, {
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'HUG',
      maxWidth: 63,
      width: 63,
      height: 12
    })
    const text = graph.createNode('TEXT', card.id, {
      text: 'x'.repeat(20),
      textAutoResize: 'WIDTH_AND_HEIGHT',
      layoutGrow: 1,
      width: 140,
      height: 12
    })

    run(graph, () => computeAllLayouts(graph))

    expect(graph.getNode(card.id)).toMatchObject({ width: 63 })
    expect(graph.getNode(text.id)).toMatchObject({ width: 63, height: 36 })
  })

  test('centres text that measures shorter than saved in a saved hug row', () => {
    setTextMeasurer(() => ({ width: 94, height: 12 }))
    const graph = new SceneGraph()
    const holder = graph.createNode('FRAME', graph.getPages()[0].id, {
      layoutMode: 'VERTICAL',
      primaryAxisSizing: 'FIXED',
      counterAxisSizing: 'FIXED',
      width: 200,
      height: 100,
      derivedLayout: { x: 0, y: 0, width: 200, height: 100 },
      ...figSource(graph, 1)
    })
    const row = graph.createNode('FRAME', holder.id, {
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'HUG',
      counterAxisAlign: 'CENTER',
      width: 134,
      height: 40,
      derivedLayout: { x: 0, y: 0, width: 134, height: 40 },
      ...figSource(graph, 2)
    })
    const label = graph.createNode('TEXT', row.id, {
      text: 'x',
      textAutoResize: 'HEIGHT',
      y: 11.5,
      width: 94,
      height: 17,
      derivedLayout: { x: 0, y: 11.5, width: 94, height: 17 },
      ...figSource(graph, 3)
    })
    graph.createNode('RECTANGLE', row.id, {
      x: 94,
      width: 40,
      height: 40,
      derivedLayout: { x: 94, y: 0, width: 40, height: 40 },
      ...figSource(graph, 4)
    })

    run(graph, () => graph.applyDerivedLayoutDuring(() => computeAllLayouts(graph)))

    expect(graph.getNode(label.id)).toMatchObject({ y: 14, width: 94, height: 12 })
  })

  test('lets stretched text wrapped by a capped frame take the height of its lines', () => {
    setTextMeasurer(wrapAtMaxWidth)
    const graph = new SceneGraph()
    const holder = graph.createNode('FRAME', graph.getPages()[0].id, {
      layoutMode: 'VERTICAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'HUG',
      width: 103,
      height: 103
    })
    const capped = graph.createNode('FRAME', holder.id, {
      layoutMode: 'VERTICAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'HUG',
      maxWidth: 63,
      width: 33,
      height: 55,
      derivedLayout: { x: 0, y: 0, width: 46, height: 55 }
    })
    const text = graph.createNode('TEXT', capped.id, {
      text: 'x'.repeat(11),
      textAutoResize: 'HEIGHT',
      layoutAlignSelf: 'STRETCH',
      width: 80,
      height: 148
    })

    run(graph, () => graph.applyDerivedLayoutDuring(() => computeAllLayouts(graph)))

    expect(graph.getNode(text.id)).toMatchObject({ x: 0, y: 0, width: 63, height: 24 })
  })

  test('places text whose saved size is stale as a fresh layout does', () => {
    setTextMeasurer(wrapAtMaxWidth)
    const graph = new SceneGraph()
    const holder = graph.createNode('FRAME', graph.getPages()[0].id, {
      layoutMode: 'VERTICAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'HUG',
      width: 145,
      height: 105
    })
    const row = graph.createNode('FRAME', holder.id, {
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'HUG',
      width: 48,
      height: 116,
      derivedLayout: { x: 0, y: 0, width: 48, height: 116 }
    })
    const text = graph.createNode('TEXT', row.id, {
      text: 'x',
      textAutoResize: 'HEIGHT',
      width: 146,
      height: 44,
      derivedLayout: { x: 14, y: 14, width: 45, height: 129 }
    })

    run(graph, () => graph.applyDerivedLayoutDuring(() => computeAllLayouts(graph)))

    expect(graph.getNode(text.id)).toMatchObject({ x: 0, y: 0, width: 45, height: 12 })
  })
})
