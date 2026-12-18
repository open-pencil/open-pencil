import type { Canvas } from '@open-pencil/canvaskit'
import type { SceneNode, SceneGraph } from '@open-pencil/scene-graph'
import type { Mat3 } from '@open-pencil/scene-graph/matrix'
import type { Rect } from '@open-pencil/scene-graph/primitives'
import { shownStatusState } from '@open-pencil/scene-graph/statuses'

import type { RenderOverlays, SkiaRenderer } from '#core/canvas/renderer/skia'
import { SECTION_TITLE_RADIUS } from '#core/constants'

import { labelLayout, labelViewport, type LabelLayout } from './layout'
import { drawTitleMarks, type TitlePlacement } from './marks'
import { drawSectionStatus, placeStatusLabel, SECTION_STATUS_ROOM } from './status'
import { frameTitleBackground, frameTitleColor, sectionLabelColors } from './style'
import { frameLabelPlacement, labelScreenMatrix, labelTransform } from './transform'

export function drawSectionTitles(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  overlays?: RenderOverlays
): void {
  const provider = r.fontProvider
  if (!r.chromeFonts.sectionTitle || !provider) return

  const sections = r.labelCache.getSections(
    graph,
    labelViewport(r.worldViewport, r.zoom),
    overlays?.rotationPreview
  )
  if (sections.length === 0) return

  for (const { node, nested } of sections) {
    if (node.id === overlays?.renamingLabelId) continue
    drawSectionTitle(r, canvas, provider, node, graph, nested, overlays)
  }
}

function drawSectionTitle(
  r: SkiaRenderer,
  canvas: Canvas,
  provider: NonNullable<SkiaRenderer['fontProvider']>,
  node: SceneNode,
  graph: SceneGraph,
  nested: boolean,
  overlays?: RenderOverlays
): void {
  const status = shownStatusState(graph, node)
  // A title leaves room for its status, so zooming out cuts the title short, not the status.
  const titleWidth = node.width * r.zoom - (status ? SECTION_STATUS_ROOM : 0)
  const initialLayout = labelLayout('section', titleWidth, nested)
  if (!initialLayout) return
  const { background, foreground, border, hover } = sectionLabelColors(r, graph, node)
  r.labelParagraphCache.use(
    r.ck,
    provider,
    node.name,
    initialLayout.fontSize,
    initialLayout.maxTextWidth,
    foreground,
    r.fontGeneration,
    ({ paragraph, metrics }) => {
      const layout = labelLayout('section', titleWidth, nested, metrics)
      if (!layout) return
      canvas.save()
      try {
        const matrix = labelScreenMatrix(labelTransform(node, graph, overlays?.rotationPreview), r)
        canvas.concat(matrix)
        r.auxFill.setColorComponents(background.r, background.g, background.b, background.a)
        const { x, y, width, height } = layout.bounds
        const bounds = r.ck.RRectXY(
          r.ck.LTRBRect(x, y, x + width, y + height),
          SECTION_TITLE_RADIUS,
          SECTION_TITLE_RADIUS
        )
        canvas.drawRRect(bounds, r.auxFill)
        if (overlays?.hoveredNodeId === node.id) {
          r.auxFill.setColor(hover)
          canvas.drawRRect(bounds, r.auxFill)
        }
        r.auxStroke.setColor(border)
        r.auxStroke.setStrokeWidth(1)
        r.auxStroke.setPathEffect(null)
        canvas.drawRRect(bounds, r.auxStroke)
        r.auxFill.setColor(foreground)
        canvas.drawParagraph(paragraph, layout.text.x, layout.text.y)
        if (status) {
          const colors = { background, foreground, border }
          const place = (rect: Rect) => placeStatusLabel(r, node.id, matrix, rect)
          const width = node.width * r.zoom
          drawSectionStatus(r, canvas, provider, status, layout.bounds, colors, width, place)
        }
      } finally {
        canvas.restore()
      }
    },
    initialLayout.fontWeight
  )
}

export function drawComponentLabels(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  selectedIds: ReadonlySet<string>,
  overlays?: RenderOverlays
): void {
  if (!r.chromeFonts.componentLabel || !r.fontProvider) return

  const components = r.labelCache.getComponents(
    graph,
    labelViewport(r.worldViewport, r.zoom),
    overlays?.rotationPreview
  )
  if (components.length === 0) return

  const provider = r.fontProvider
  const compColor = r.compColor()

  for (const { node, inside } of components) {
    const width = node.width * r.zoom
    const title = labelLayout('component', width, inside)
    if (!title) continue
    canvas.save()
    const matrix = labelScreenMatrix(labelTransform(node, graph, overlays?.rotationPreview), r)
    canvas.concat(matrix)
    const context = { graph, selectedIds, overlays }
    const placement = titlePlacementOf(r, node, { width, matrix, title, color: compColor }, context)
    drawTitleMarks(r, canvas, graph, placement, overlays, (maxWidth) => {
      const layout = labelLayout('component', maxWidth, inside)
      if (!layout?.icon) return 0
      drawComponentIcon(r, canvas, node, layout.icon)
      // The field renaming a component starts after its icon and stands in for its name.
      if (node.id === overlays?.renamingLabelId) return null
      const textWidth = r.labelParagraphCache.draw(
        r.ck,
        canvas,
        provider,
        node.name,
        layout.fontSize,
        layout.maxTextWidth,
        compColor,
        r.fontGeneration,
        layout.text.x,
        layout.text.y,
        layout.fontWeight
      )
      return layout.text.x + textWidth
    })
    canvas.restore()
  }
}

/** Where a frame's or component's title is drawn, and what decides its buttons and backdrop. */
function titlePlacementOf(
  r: SkiaRenderer,
  node: SceneNode,
  {
    width,
    matrix,
    title,
    color
  }: { width: number; matrix: Mat3; title: LabelLayout; color: Float32Array },
  {
    graph,
    selectedIds,
    overlays
  }: {
    graph: SceneGraph
    selectedIds: ReadonlySet<string>
    overlays: RenderOverlays | undefined
  }
): TitlePlacement {
  return {
    node,
    width,
    matrix,
    textY: title.text.y,
    color,
    focused: selectedIds.has(node.id) || focusedByPointer(graph, node.id, overlays),
    background: () => frameTitleBackground(r, graph, node, title, overlays?.rotationPreview)
  }
}

/**
 * Whether the pointer is on a layer, on anything inside it, or on the strip its hover buttons take
 * once shown, any of which shows them.
 */
function focusedByPointer(
  graph: SceneGraph,
  nodeId: string,
  overlays: RenderOverlays | undefined
): boolean {
  const hovered = overlays?.hoveredNodeId
  if (overlays?.hoveredTitleRow === nodeId || hovered === nodeId) return true
  return !!hovered && graph.isDescendant(hovered, nodeId)
}

/** The diamond before a component's name, or the four of a set's. */
function drawComponentIcon(r: SkiaRenderer, canvas: Canvas, node: SceneNode, icon: Rect): void {
  const radius = icon.width / 2
  const cx = icon.x + radius
  const cy = icon.y + radius
  const path = new r.ck.PathBuilder()
  const diamond = (x: number, y: number, size: number) => {
    path.moveTo(x, y - size)
    path.lineTo(x + size, y)
    path.lineTo(x, y + size)
    path.lineTo(x - size, y)
    path.close()
  }
  if (node.type === 'COMPONENT_SET') {
    const size = radius * 0.45
    const offset = size + radius * 0.2
    for (const [dx, dy] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1]
    ])
      diamond(cx + dx * offset, cy + dy * offset, size)
  } else diamond(cx, cy, radius)
  const drawn = path.detachAndDelete()
  r.auxFill.setColor(r.compColor())
  canvas.drawPath(drawn, r.auxFill)
  drawn.delete()
}

/**
 * Names above the frames on the page and in sections, as Figma shows them: faded, or in the
 * selection color while the frame is selected or hovered. A frame holding layers is a background
 * that a click on its body does not select, so its name is how it is picked.
 */
export function drawFrameTitles(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  selectedIds: ReadonlySet<string>,
  overlays?: RenderOverlays
): void {
  const provider = r.fontProvider
  if (!r.chromeFonts.label || !provider) return

  const frames = r.labelCache.getFrames(
    graph,
    labelViewport(r.worldViewport, r.zoom),
    overlays?.rotationPreview
  )
  for (const { node } of frames) {
    if (node.id === overlays?.renamingLabelId) continue
    const transform = frameLabelPlacement(node, graph, overlays?.rotationPreview)
    const width = transform.width * r.zoom
    const title = labelLayout('frame', width)
    if (!title) continue
    const highlighted = selectedIds.has(node.id) || overlays?.hoveredNodeId === node.id
    const color = frameTitleColor(r, graph, node, title, highlighted, overlays?.rotationPreview)
    canvas.save()
    const matrix = labelScreenMatrix(transform, r)
    canvas.concat(matrix)
    const context = { graph, selectedIds, overlays }
    const placement = titlePlacementOf(r, node, { width, matrix, title, color }, context)
    drawTitleMarks(r, canvas, graph, placement, overlays, (maxWidth) => {
      const layout = labelLayout('frame', maxWidth)
      return layout ? drawFrameName(r, canvas, provider, node.name, layout, color) : 0
    })
    canvas.restore()
  }
}

/** A frame's name at its place in the title, and how wide it came out. */
function drawFrameName(
  r: SkiaRenderer,
  canvas: Canvas,
  provider: NonNullable<SkiaRenderer['fontProvider']>,
  name: string,
  layout: LabelLayout,
  color: Float32Array
): number {
  return r.labelParagraphCache.draw(
    r.ck,
    canvas,
    provider,
    name,
    layout.fontSize,
    layout.maxTextWidth,
    color,
    r.fontGeneration,
    layout.text.x,
    layout.text.y,
    layout.fontWeight
  )
}
