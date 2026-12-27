import { groupBy } from 'es-toolkit/array'

import type { Path, PathBuilder } from '@open-pencil/canvaskit'
import type { SceneNode } from '@open-pencil/scene-graph'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import type { Rect } from '@open-pencil/scene-graph/primitives'
import { textVerticalOffset } from '@open-pencil/scene-graph/text'

import { stageTargets } from '#core/canvas/issues/layout'
import type { PageKey } from '#core/canvas/renderer/page-key'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import { withTextParagraph } from '#core/canvas/text'
import { createSceneGeometry, type RotationPreview } from '#core/geometry'
import { covers } from '#core/geometry/viewport'
import { shownSourceIndices, shownText } from '#core/text/case'
import { fontManager } from '#core/text/font/manager'

import type { TextRangeMark } from './types'

type TextRange = Pick<TextRangeMark, 'start' | 'end'>

/** A text layer with marks, as staged in world space. */
export interface StagedTextMarks {
  node: SceneNode
  marks: readonly TextRangeMark[]
  /** The layer's box where it shows. */
  bounds: Rect
  /** What the frames that clip the layer leave of it; null where none does. */
  clip: Rect | null
  toWorld: Mat3
  /** Whether a frame cuts through the layer, so its marks are drawn clipped, on their own. */
  cut: boolean
}

/** Layers whose text is at most `maxFontSize`, which one path in world space can mark together. */
export interface StagedTextMarkGroup {
  maxFontSize: number
  layers: readonly StagedTextMarks[]
}

/** What decides the marks besides the page: what is found, and how the canvas shows it now. */
export interface TextMatchStageOptions {
  matches: readonly TextRangeMark[]
  preview: RotationPreview | null | undefined
  /** Text being typed, which is left unmarked. */
  editingTextId: string | null | undefined
  /** Whether text can be laid out yet; until then a mark covers its whole layer. */
  fontsLoaded: boolean
}

interface StageKey extends TextMatchStageOptions {
  page: PageKey
  fonts: number
}

function sameKey(a: StageKey, b: StageKey): boolean {
  return (
    a.page === b.page &&
    a.matches === b.matches &&
    a.preview === b.preview &&
    a.editingTextId === b.editingTextId &&
    a.fontsLoaded === b.fontsLoaded &&
    a.fonts === b.fonts
  )
}

/**
 * The text layers a canvas marks, kept between frames. Finding what clips each layer and where its
 * ranges lie costs a walk and a layout, so each is done once per change to the document, the
 * matches, or the fonts; pan and zoom only place what is kept.
 */
export class TextMatchStage {
  private staged: readonly StagedTextMarkGroup[] = []
  private readonly rects = new Map<TextRangeMark, readonly Rect[]>()
  private readonly offsets = new Map<SceneNode, readonly number[] | null>()
  private readonly paths = new Map<StagedTextMarkGroup, Path>()
  private key: StageKey | null = null

  update(page: PageKey, options: TextMatchStageOptions): readonly StagedTextMarkGroup[] {
    const key: StageKey = { ...options, page, fonts: fontManager.generation() }
    if (!this.key || !sameKey(this.key, key)) {
      this.clear()
      this.staged = stage(key)
      this.key = key
    }
    return this.staged
  }

  /** Where a mark's characters lie in their layer, one rectangle per line and style. */
  rectsOf(r: SkiaRenderer, node: SceneNode, mark: TextRangeMark): readonly Rect[] {
    const known = this.rects.get(mark)
    if (known) return known
    const rects = rangeRects(r, node, this.shownRange(node, mark))
    this.rects.set(mark, rects)
    return rects
  }

  /** A mark's range in its layer's text as shown, whose case is worked out once for all its marks. */
  private shownRange(node: SceneNode, { start, end }: TextRangeMark): TextRange {
    let offsets = this.offsets.get(node)
    if (offsets === undefined) {
      offsets = shownOffsets(node)
      this.offsets.set(node, offsets)
    }
    return offsets ? { start: offsets[start], end: offsets[end] } : { start, end }
  }

  /** A group's marks as one path in world space, which a page of tiny text draws in one call. */
  pathOf(r: SkiaRenderer, group: StagedTextMarkGroup): Path {
    const known = this.paths.get(group)
    if (known) return known
    const path = new r.ck.PathBuilder()
    for (const layer of group.layers) {
      if (layer.cut) continue
      for (const mark of layer.marks) {
        for (const rect of this.rectsOf(r, layer.node, mark)) addMark(path, rect, layer.toWorld)
      }
    }
    const built = path.detachAndDelete()
    this.paths.set(group, built)
    return built
  }

  clear(): void {
    this.staged = []
    this.rects.clear()
    this.offsets.clear()
    for (const path of this.paths.values()) path.delete()
    this.paths.clear()
    this.key = null
  }
}

/** Adds a mark's corners where they lie in the world. */
function addMark(path: PathBuilder, rect: Rect, toWorld: Mat3): void {
  const [left, top, right, bottom] = [rect.x, rect.y, rect.x + rect.width, rect.y + rect.height]
  path.addPolygon(
    Matrix.mapPoints(toWorld, [left, top, right, top, right, bottom, left, bottom]),
    true
  )
}

/**
 * For each character of the text, where it starts in the text as shown, whose case can lengthen it,
 * as `ß` does in capitals, or shorten it; null where it is shown as written.
 */
function shownOffsets(node: SceneNode): readonly number[] | null {
  if (shownText(node) === node.text) return null
  const offsets: number[] = []
  const sources = shownSourceIndices(node)
  for (const [shown, source] of sources.entries()) {
    while (offsets.length <= source) offsets.push(shown)
  }
  while (offsets.length <= node.text.length) offsets.push(sources.length)
  return offsets
}

function stage({ page, matches, preview, editingTextId }: StageKey): StagedTextMarkGroup[] {
  const geometry = createSceneGeometry(page.graph, preview)
  const onPage = matches.filter(
    (mark) => mark.pageId === page.pageId && mark.nodeId !== editingTextId
  )
  const layers = Object.entries(groupBy(onPage, (mark) => mark.nodeId)).flatMap(
    ([nodeId, marks]): StagedTextMarks[] => {
      const node = page.graph.getNode(nodeId)
      const place = node && stageTargets(page.graph, node, page.pageId ?? '', geometry)
      if (!place) return []
      const toWorld = geometry.worldMatrix(node)
      return [
        {
          node,
          marks,
          bounds: place.targets[0],
          clip: place.clip,
          toWorld,
          cut: place.clip !== null && !covers(place.clip, geometry.bounds(node))
        }
      ]
    }
  )
  const bySize = groupBy(layers, ({ node }) => Math.ceil(Math.log2(node.fontSize)))
  return Object.entries(bySize).map(([size, sized]) => ({
    maxFontSize: 2 ** Number(size),
    layers: sized
  }))
}

/** Where `range` of the text as shown lies in its layer. */
function rangeRects(r: SkiaRenderer, node: SceneNode, { start, end }: TextRange): Rect[] {
  // Letters on a path stand apart from any straight layout, so the whole text is marked.
  if (node.textPathData !== null || !r.fontsLoaded) {
    return [{ x: 0, y: 0, width: node.width, height: node.height }]
  }
  return withTextParagraph(r, node, r.ck.BLACK, { halfLeading: true }, (paragraph) => {
    const offset = textVerticalOffset(node, paragraph.getHeight())
    const { RectHeightStyle, RectWidthStyle } = r.ck
    const ranges = paragraph.getRectsForRange(start, end, RectHeightStyle.Max, RectWidthStyle.Tight)
    return joinedOnLine(
      ranges.map(({ rect: [left, top, right, bottom] }) => ({
        x: left,
        y: top + offset,
        width: right - left,
        height: bottom - top
      }))
    )
  })
}

/** Rectangles that meet on one line as one, so a match across two styles has no seam in it. */
function joinedOnLine(rects: readonly Rect[]): Rect[] {
  const joined: Rect[] = []
  for (const rect of rects) {
    const last = joined.at(-1)
    const meets =
      last !== undefined &&
      Math.abs(last.x + last.width - rect.x) < 0.5 &&
      rect.y < last.y + last.height &&
      last.y < rect.y + rect.height
    if (!meets) {
      joined.push({ ...rect })
      continue
    }
    const top = Math.min(last.y, rect.y)
    last.height = Math.max(last.y + last.height, rect.y + rect.height) - top
    last.width = rect.x + rect.width - last.x
    last.y = top
  }
  return joined
}
