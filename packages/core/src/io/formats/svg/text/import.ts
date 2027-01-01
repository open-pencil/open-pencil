import { isEqual } from 'es-toolkit/predicate'

import type {
  CharacterStyleOverride,
  SceneGraph,
  SceneNode,
  StyleRun
} from '@open-pencil/scene-graph'
import { localTransformFromWorld } from '@open-pencil/scene-graph/coordinate'
import { faceLoadKey } from '@open-pencil/scene-graph/font-style'
import Matrix from '@open-pencil/scene-graph/matrix'
import { pixelLength } from '@open-pencil/scene-graph/text'

import type { SVGElementLayer } from '#core/icons/types'
import { measureTextForLayout, measuringTextOf } from '#core/layout/text/measurement'
import type {
  SVGVectorizeResult,
  VectorizedText,
  VectorizedTextPiece
} from '#core/vector/vectorize/svg/to-vectors'

const ALIGN = { start: 'LEFT', middle: 'CENTER', end: 'RIGHT' } as const
const RTL_ANCHOR = { start: 'end', middle: 'middle', end: 'start' } as const
const TEXT_DIRECTION = { ltr: 'LTR', rtl: 'RTL' } as const
/** SVG text imports as Regular below this weight and as Bold from it, as Figma imports it. */
const BOLD_FROM = 600
const REGULAR_WEIGHT = 400
const BOLD_WEIGHT = 700
/** How much of its width a text anchored this way sits left of `x`. */
const ANCHOR_OFFSET = { start: 0, middle: 0.5, end: 1 } as const

type Run = VectorizedTextPiece['runs'][number]

/**
 * A drawing with each run of its text, its masks' included, in the weight SVG import takes it in:
 * Regular or Bold, as Figma imports SVG text. Figma also imports bold italic text upright; here
 * the slant is kept.
 */
export function importedTextWeights<T extends Pick<SVGVectorizeResult, 'texts' | 'masks'>>(
  drawing: T
): T {
  const texts = drawing.texts.map((text) => ({
    ...text,
    pieces: text.pieces.map((piece) => ({
      ...piece,
      runs: piece.runs.map((run) => ({
        ...run,
        fontWeight: run.fontWeight >= BOLD_FROM ? BOLD_WEIGHT : REGULAR_WEIGHT
      }))
    }))
  }))
  const masks = new Map(
    Array.from(drawing.masks, ([key, mask]) => [key, importedTextWeights(mask)] as const)
  )
  return { ...drawing, texts, masks }
}

/** Every text a drawing sets, those its masks draw included. */
function drawnTexts(drawing: Pick<SVGVectorizeResult, 'texts' | 'masks'>): VectorizedText[] {
  return [...drawing.texts, ...[...drawing.masks.values()].flatMap(drawnTexts)]
}

/** A run's style in the text's own units; `scale` takes SVG units to the import's. */
function runStyle(
  run: Run,
  scale: number
): Required<
  Pick<
    CharacterStyleOverride,
    | 'fontFamily'
    | 'fontSize'
    | 'fontWeight'
    | 'italic'
    | 'letterSpacing'
    | 'textDecoration'
    | 'fills'
  >
> {
  return {
    // Figma imports SVG text in a font it does not know as Inter.
    fontFamily: run.fontFamily ?? 'Inter',
    fontSize: run.fontSize * scale,
    fontWeight: run.fontWeight,
    italic: run.italic,
    letterSpacing: pixelLength(run.letterSpacing * scale),
    textDecoration: run.textDecoration,
    fills: run.fills
  }
}

/** Later runs as style runs over the first run's style, which the layer takes. */
function styleRuns(runs: Run[], scale: number): StyleRun[] {
  const base = runStyle(runs[0], scale)
  const result: StyleRun[] = []
  let start = 0
  for (const run of runs) {
    const style = runStyle(run, scale)
    const override = Object.fromEntries(
      Object.entries(style).filter(
        ([key, value]) => !isEqual(value, base[key as keyof typeof base])
      )
    ) as CharacterStyleOverride
    if (Object.keys(override).length > 0)
      result.push({ start, length: run.text.length, style: override })
    start += run.text.length
  }
  return result
}

/**
 * A text layer sized to its characters and placed as Figma places SVG text: its top a font size
 * above the baseline, its left, centre, or right edge on `x` by `text-anchor`.
 */
function createTextPiece(
  graph: SceneGraph,
  parentId: string,
  piece: VectorizedTextPiece,
  matrix: VectorizedText['matrix'],
  props: Partial<SceneNode>
): SceneNode {
  const scale = Math.hypot(matrix[0], matrix[3]) || 1
  const characters = piece.runs.map((run) => run.text).join('')
  const anchor = piece.direction === 'rtl' ? RTL_ANCHOR[piece.anchor] : piece.anchor
  const node = graph.createNode('TEXT', parentId, {
    name: characters,
    ...props,
    ...runStyle(piece.runs[0], scale),
    text: characters,
    styleRuns: styleRuns(piece.runs, scale),
    textAlignHorizontal: ALIGN[anchor],
    textDirection: TEXT_DIRECTION[piece.direction],
    textAutoResize: 'WIDTH_AND_HEIGHT',
    lineHeight: null,
    width: 0
  })
  const size = measuringTextOf(graph, () => measureTextForLayout(node))
  const width = size.width / scale
  const left = width * ANCHOR_OFFSET[anchor]
  const world = Matrix.multiply(
    matrix,
    Matrix.translated(piece.x - left, piece.y - piece.runs[0].fontSize),
    Matrix.scaled(1 / scale, 1 / scale)
  )
  const sized = { ...node, width: size.width, height: size.height }
  const place = localTransformFromWorld(sized, world, Matrix.identity())
  graph.updateNode(node.id, { width: size.width, height: size.height, ...place })
  return node
}

/** Text layers for a `<text>`; one with several pieces is a group of them, as in Figma. */
export function createSVGText(
  graph: SceneGraph,
  parentId: string,
  text: VectorizedText,
  element: SVGElementLayer,
  createGroup: (parentId: string, props: Partial<SceneNode>) => string
): void {
  if (text.pieces.length === 1) {
    createTextPiece(graph, parentId, text.pieces[0], text.matrix, {
      ...(element.name ? { name: element.name } : {}),
      opacity: element.opacity,
      visible: element.visible
    })
    return
  }
  const groupId = createGroup(parentId, {
    name: element.name ?? 'Group',
    opacity: element.opacity,
    visible: element.visible
  })
  for (const piece of text.pieces) createTextPiece(graph, groupId, piece, text.matrix, {})
}

/** The fonts an import's text is drawn in, to load before it is measured and placed. */
export function svgImportFonts(data: Pick<SVGVectorizeResult, 'texts' | 'masks'>): Array<{
  family: string
  style: string
  characters: string
}> {
  const fonts = new Map<string, { family: string; style: string; characters: string }>()
  for (const run of drawnTexts(data).flatMap((text) =>
    text.pieces.flatMap((piece) => piece.runs)
  )) {
    const family = run.fontFamily ?? 'Inter'
    const style = faceLoadKey(run.fontWeight, run.italic)
    const key = `${family}\u0000${style}`
    const font = fonts.get(key) ?? { family, style, characters: '' }
    fonts.set(key, { ...font, characters: font.characters + run.text })
  }
  return [...fonts.values()]
}
