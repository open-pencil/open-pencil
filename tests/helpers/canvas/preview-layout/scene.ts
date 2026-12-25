import { computeAllLayouts } from '@open-pencil/core/layout'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { withBehaviour } from '@open-pencil/scene-graph/behaviours'
import type { Rect } from '@open-pencil/scene-graph/primitives'
import { solid } from '@open-pencil/test-support/paints'

/** The frame to preview, with its size and its layers' boxes in their parents by name. */
export interface PreviewLayoutScene {
  id: string
  width: number
  height: number
  boxes: Record<string, Rect>
}

/** A button, so the frame that holds an instance of it runs as a preview island. */
function createButton(graph: SceneGraph, pageId: string) {
  const button = graph.createNode('COMPONENT', pageId, { x: 600, y: 120, width: 107, height: 34 })
  const behaviour = { kind: 'button', booleans: {}, texts: {}, numbers: {}, parts: {} } as const
  graph.updateNode(button.id, { pluginData: withBehaviour(button, behaviour) })
  return button
}

function laidOut(graph: SceneGraph, pageId: string, frame: SceneNode): PreviewLayoutScene {
  computeAllLayouts(graph, pageId)
  const boxes = graph
    .getChildren(frame.id)
    .map(({ name, x, y, width, height }) => [name, { x, y, width, height }])
  return {
    id: frame.id,
    width: graph.getNode(frame.id)?.width ?? 0,
    height: graph.getNode(frame.id)?.height ?? 0,
    boxes: Object.fromEntries(boxes)
  }
}

/** A space-between row 12 px too narrow for its label and control. */
export function createOverfullRow(graph: SceneGraph, pageId: string): PreviewLayoutScene {
  const button = createButton(graph, pageId)
  const row = graph.createNode('FRAME', pageId, {
    x: 120,
    y: 120,
    width: 312,
    height: 60,
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'FIXED',
    primaryAxisAlign: 'SPACE_BETWEEN',
    counterAxisAlign: 'CENTER',
    itemSpacing: 16
  })
  graph.createNode('RECTANGLE', row.id, { name: 'Label', width: 217, height: 34 })
  graph.createInstance(button.id, row.id, { name: 'Control' })
  return laidOut(graph, pageId, row)
}

/** A card whose stroke is left out of layout, holding a layer that fills it and two lines of text. */
export function createStrokedCard(graph: SceneGraph, pageId: string): PreviewLayoutScene {
  const button = createButton(graph, pageId)
  const card = graph.createNode('FRAME', pageId, {
    x: 120,
    y: 120,
    width: 360,
    layoutMode: 'VERTICAL',
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'FIXED',
    paddingTop: 24,
    paddingRight: 24,
    paddingBottom: 24,
    paddingLeft: 24,
    strokes: [{ ...solid(0, 0, 0), weight: 1, align: 'INSIDE' }]
  })
  graph.createNode('RECTANGLE', card.id, { name: 'Fill', height: 20, layoutAlignSelf: 'STRETCH' })
  graph.createNode('TEXT', card.id, {
    name: 'Lines',
    text: 'One\nTwo',
    fontFamily: 'Inter',
    fontSize: 15,
    textAutoResize: 'WIDTH_AND_HEIGHT'
  })
  graph.createInstance(button.id, card.id, { name: 'Control' })
  return laidOut(graph, pageId, card)
}

/** A top-level row that hugs its content, holding auto-sized text and, last, a control. */
function huggingRow(
  graph: SceneGraph,
  pageId: string,
  layout: Partial<SceneNode>,
  fill: (row: SceneNode, text: (name: string, text: string, fontSize: number) => void) => void
): PreviewLayoutScene {
  const button = createButton(graph, pageId)
  const row = graph.createNode('FRAME', pageId, {
    x: 120,
    y: 120,
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'HUG',
    ...layout
  })
  fill(row, (name, text, fontSize) => {
    graph.createNode('TEXT', row.id, {
      name,
      text,
      fontFamily: 'Inter',
      fontSize,
      textAutoResize: 'WIDTH_AND_HEIGHT'
    })
  })
  graph.createInstance(button.id, row.id, { name: 'Control' })
  return laidOut(graph, pageId, row)
}

/** A row that hugs a one-line label and a control, as wide as the label makes it. */
export function createHuggingRow(graph: SceneGraph, pageId: string): PreviewLayoutScene {
  return huggingRow(graph, pageId, { counterAxisAlign: 'MIN', itemSpacing: 12 }, (_, text) =>
    text('Label', 'A label that stays on one line', 14)
  )
}

/** A row that aligns 32 px and 12 px text and a box by baseline. */
export function createBaselineRow(graph: SceneGraph, pageId: string): PreviewLayoutScene {
  return huggingRow(
    graph,
    pageId,
    { counterAxisAlign: 'BASELINE', itemSpacing: 8 },
    (row, text) => {
      text('Big', 'Big', 32)
      text('Small', 'Small', 12)
      graph.createNode('RECTANGLE', row.id, { name: 'Box', width: 20, height: 20 })
    }
  )
}
