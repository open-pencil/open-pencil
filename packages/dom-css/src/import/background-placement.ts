import type { Fill, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { TRANSPARENT } from '@open-pencil/scene-graph/constants'
import { nodeCornerRadii } from '@open-pencil/scene-graph/corners'
import { dimension, splitCSSValue } from '@open-pencil/scene-graph/css'
import { gradientTransformInBox } from '@open-pencil/scene-graph/gradient'
import type { Matrix, Rect, Size, Vector } from '@open-pencil/scene-graph/primitives'

import type { ContentInsets } from './box'
import { gradientFillFromCSS } from './gradients'
import type { BackgroundImage, BackgroundPicture, Repeat } from './image-fills'
import { liftBackground } from './stacking'

/** A length or percentage of `total`, as one value of `background-size` or `-position` gives. */
function lengthOf(value: string | undefined, total: number): number | null {
  const parsed = value ? dimension(value) : null
  if (!parsed) return null
  if (parsed.unit === '%') return (total * parsed.number) / 100
  return parsed.unit === 'px' || parsed.unit === '' ? parsed.number : null
}

/**
 * The size `background-size` draws a picture of `natural` size at in `box`. A picture with no
 * proportions of its own, as a gradient is, fills the box along every side left `auto`.
 */
function pictureSize(size: string, box: Size, natural: Size, proportional = true): Size {
  const sizing = size.trim().toLowerCase()
  if (!proportional) {
    const [across, down = 'auto'] = splitCSSValue(sizing)
    return {
      width: lengthOf(across, box.width) ?? box.width,
      height: lengthOf(down, box.height) ?? box.height
    }
  }
  if (sizing === 'cover' || sizing === 'contain') {
    const scale = (sizing === 'cover' ? Math.max : Math.min)(
      box.width / natural.width,
      box.height / natural.height
    )
    return { width: natural.width * scale, height: natural.height * scale }
  }
  const [across, down = 'auto'] = splitCSSValue(sizing)
  const width = lengthOf(across, box.width)
  const height = lengthOf(down, box.height)
  // `auto` keeps the picture's proportions beside the other value, or its own size beside `auto`.
  if (width === null && height === null) return natural
  if (width === null && height !== null) {
    return { width: (height * natural.width) / natural.height, height }
  }
  if (width !== null && height === null) {
    return { width, height: (width * natural.height) / natural.width }
  }
  return { width: width ?? natural.width, height: height ?? natural.height }
}

const POSITION_KEYWORDS: Partial<Record<string, string>> = {
  left: '0%',
  top: '0%',
  center: '50%',
  right: '100%',
  bottom: '100%'
}

/** The edges a position's offsets are measured from: the axis each is on, and whether from its end. */
const POSITION_EDGES: ReadonlyMap<string, { axis: 'x' | 'y'; end: boolean }> = new Map([
  ['left', { axis: 'x', end: false }],
  ['right', { axis: 'x', end: true }],
  ['top', { axis: 'y', end: false }],
  ['bottom', { axis: 'y', end: true }]
])

/**
 * Where a position of three or four parts puts a picture with `room` left around it: each edge
 * keyword with the offset from that edge that may follow it, as `bottom 10px right 20px` has,
 * and the middle of an axis none names. `along` gives an offset on an axis, or null for one it
 * cannot read, such as a `calc()`, which leaves the picture at the edge.
 */
function edgeOffsets(
  parts: readonly string[],
  room: Vector,
  along: (value: string, axis: 'x' | 'y') => number | null
): Vector {
  const at = { x: room.x / 2, y: room.y / 2 }
  for (const [index, part] of parts.entries()) {
    const edge = POSITION_EDGES.get(part)
    if (!edge) continue
    const next = parts.at(index + 1)
    const offset =
      next === undefined || next === 'center' || POSITION_EDGES.has(next)
        ? 0
        : (along(next, edge.axis) ?? 0)
    at[edge.axis] = edge.end ? room[edge.axis] - offset : offset
  }
  return at
}

/**
 * Where `background-position` puts a picture of `size` in `box`: a percentage of the room left.
 * A keyword names its own axis, so `top right` and a lone `top` are read as CSS reads them, and
 * an edge may be followed by an offset from it.
 */
function pictureOffset(position: string, box: Size, size: Size): Vector {
  const parts = splitCSSValue(position.trim().toLowerCase())
  const room = { x: box.width - size.width, y: box.height - size.height }
  const total = { x: box.width, y: box.height }
  const offset = (value: string, axis: 'x' | 'y') => {
    const parsed = dimension(value)
    if (parsed?.unit === '%') return (room[axis] * parsed.number) / 100
    return lengthOf(value, total[axis])
  }
  if (parts.length > 2) return edgeOffsets(parts, room, offset)
  // A part of a two-part position that cannot be read is the middle, as `center` is.
  const along = (value: string, axis: 'x' | 'y') => offset(value, axis) ?? room[axis] / 2
  const [first = 'center', second = 'center'] = parts
  const swapped = first === 'top' || first === 'bottom' || second === 'left' || second === 'right'
  const [across, down] = (swapped ? [second, first] : [first, second]).map(
    (value) => POSITION_KEYWORDS[value] ?? value
  )
  return { x: along(across, 'x'), y: along(down, 'y') }
}

/**
 * Where `background-size` and `background-position`, or their `mask-` twins, put a picture of
 * `natural` size in `box`, from the box's top left.
 */
export function pictureRect(
  size: string,
  position: string,
  box: Size,
  natural: Size,
  proportional = true
): Rect {
  const drawn = pictureSize(size, box, natural, proportional)
  return { ...pictureOffset(position, box, drawn), ...drawn }
}

/** Maps a layer's area onto the part of a picture at `picture` in its parent that the area shows. */
function cropTransform(area: Rect, picture: Rect): Matrix {
  return {
    m00: area.width / picture.width,
    m01: 0,
    m02: (area.x - picture.x) / picture.width,
    m10: 0,
    m11: area.height / picture.height,
    m12: (area.y - picture.y) / picture.height
  }
}

/**
 * The fill a picture paints over the part `area` of a layer when the whole picture sits at
 * `picture` there: a raster image cropped to the area, or a gradient read for the picture's box
 * and moved so that the area shows its part of it. Null for a gradient that cannot be read.
 */
function pictureFill(
  image: Exclude<BackgroundImage, { kind: 'svg' }>,
  area: Rect,
  picture: Rect
): Fill | null {
  const crop = cropTransform(area, picture)
  if (image.kind !== 'gradient') return cropFill(image.imageHash, crop)
  const fill = gradientFillFromCSS(image.css, picture.width, picture.height)
  if (!fill?.gradientTransform) return fill
  return {
    ...fill,
    gradientTransform: gradientTransformInBox(fill.gradientTransform, {
      x: crop.m02,
      y: crop.m12,
      width: crop.m00,
      height: crop.m11
    })
  }
}

function cropFill(imageHash: string, imageTransform: Matrix) {
  return {
    type: 'IMAGE' as const,
    imageHash,
    imageScaleMode: 'CROP' as const,
    imageTransform,
    color: TRANSPARENT,
    opacity: 1,
    visible: true
  }
}

/** A layer's area inside `insets` from its edges, in its own coordinates. */
function insetArea(node: Size, insets: ContentInsets): Rect {
  return {
    x: insets.left,
    y: insets.top,
    width: Math.max(0, node.width - insets.left - insets.right),
    height: Math.max(0, node.height - insets.top - insets.bottom)
  }
}

/**
 * Where a picture of `natural` size, given its origin box, sits in its layer, and the part of the
 * layer it shows in: null when it shows nowhere.
 */
function pictureArea(
  node: SceneNode,
  picture: BackgroundPicture,
  naturalSize: (origin: Rect) => Size
): { rect: Rect; area: Rect } | null {
  if (node.width <= 0 || node.height <= 0) return null
  const origin = insetArea(node, picture.origin)
  const natural = naturalSize(origin)
  if (natural.width <= 0 || natural.height <= 0) return null
  const size = pictureSize(picture.size, origin, natural, picture.image.kind !== 'gradient')
  if (size.width <= 0 || size.height <= 0) return null
  const offset = pictureOffset(picture.position, origin, size)
  const rect = { x: origin.x + offset.x, y: origin.y + offset.y, ...size }
  const clip = insetArea(node, picture.clip)
  const left = Math.max(clip.x, rect.x)
  const top = Math.max(clip.y, rect.y)
  const right = Math.min(clip.x + clip.width, rect.x + rect.width)
  const bottom = Math.min(clip.y + clip.height, rect.y + rect.height)
  if (right <= left || bottom <= top) return null
  return { rect, area: { x: left, y: top, width: right - left, height: bottom - top } }
}

/**
 * SVG a background shows, to draw as artwork into the frame `frameId` once placed: the frame is
 * the part of the box the picture shows in, and `picture` where the whole picture sits, from the
 * frame's top left, at the size CSS draws it.
 */
export interface BackgroundArtwork {
  frameId: string
  markup: string
  picture: Rect
  /**
   * False for the copy a pattern repeats, which is out of view and shows whole in every tile, so
   * nothing in it is left out for lying outside its frame's clip.
   */
  prune?: boolean
}

/** The size an SVG picture is drawn at in `box` when sized `auto`, read from its markup. */
export type SVGPictureSize = (markup: string, box: Size) => Size

/**
 * Places background pictures where their `background-size` and `background-position` put them,
 * once their layers have their final size: in the box `background-origin` names, painted within
 * the one `background-clip` names. A raster picture that covers the whole layer is a fill cropped
 * to it. One that covers part of it, such as an icon or an illustration at one side, is a layer of
 * its own behind the layer's children, as large as the part that shows: a fill cannot leave the
 * rest of the layer empty. An SVG picture, sized by `svgSize`, is a frame of its own there that
 * clips it, for the caller to draw the artwork into. A raster `mask-image`, placed as a picture
 * by its `mask-size` and `mask-position`, is an alpha mask under the layer's background and
 * children. A picture that repeats is a pattern, from where its copies start. Returns the artwork.
 */
export function placeBackgroundPictures(
  graph: SceneGraph,
  pictures: readonly BackgroundPicture[],
  svgSize: SVGPictureSize = (_, box) => box
): BackgroundArtwork[] {
  const placed = new Map<string, number>()
  const artwork: BackgroundArtwork[] = []
  for (const picture of pictures) {
    const node = graph.getNode(picture.nodeId)
    if (!node || node.width <= 0 || node.height <= 0) continue
    const index = placed.get(node.id) ?? 0
    const added = placePicture(graph, node, picture, index, svgSize, artwork)
    placed.set(node.id, index + added)
  }
  return artwork
}

/**
 * The size a picture has of its own in its origin box: a raster image's pixels, SVG's as its
 * markup gives it, and for a gradient, which has none, the box itself.
 */
function naturalPictureSize(image: BackgroundImage, origin: Rect, svgSize: SVGPictureSize): Size {
  if (image.kind === 'svg') return svgSize(image.markup, origin)
  return image.kind === 'gradient' ? origin : image
}

/**
 * Places one picture in `node`, the layers before it holding `index` pictures already, and
 * returns how many layers it added there. A picture that repeats is a pattern; any other one copy.
 */
function placePicture(
  graph: SceneGraph,
  node: SceneNode,
  picture: BackgroundPicture,
  index: number,
  svgSize: SVGPictureSize,
  artwork: BackgroundArtwork[]
): number {
  const { image } = picture
  const naturalSize = (origin: Rect) => naturalPictureSize(image, origin, svgSize)
  const repeated = repeatedPlacement(node, picture, naturalSize)
  // Only a fill can paint under the picture its layer shows, which is the layer's top fill.
  if (repeated && picture.underPicture) return 0
  if (repeated) return placePattern(graph, node, picture, repeated, index, artwork)
  const placement = pictureArea(node, picture, naturalSize)
  if (!placement) {
    // A mask that shows nowhere hides the whole box.
    if (image.kind === 'mask') placeMask(graph, node, null)
    return image.kind === 'mask' ? 2 : 0
  }
  const { rect, area } = placement
  // Artwork is a layer, which would paint over the picture its layer shows.
  if (image.kind === 'svg' && picture.underPicture) return 0
  if (image.kind === 'svg') {
    const frame = placeLayer(graph, node, area, [], index)
    const at = { ...rect, x: rect.x - area.x, y: rect.y - area.y }
    artwork.push({ frameId: frame.id, markup: image.markup, picture: at })
    return 1
  }
  const fill = pictureFill(image, area, rect)
  if (!fill) return 0
  if (image.kind === 'mask') {
    placeMask(graph, node, { area, fill })
    return 2
  }
  return placeFill(graph, node, picture, fill, area, index)
}

/**
 * Paints `fill` over the part `area` of `node` for one of its background pictures, the layers
 * before it holding `index` pictures already, and returns how many layers it added there. Over
 * the whole layer it is one more of its fills; a fill paints under every layer, though, so over
 * artwork or a picture placed as a layer it is a layer too, and under the picture its layer
 * shows it is a fill or nothing.
 */
function placeFill(
  graph: SceneGraph,
  node: SceneNode,
  picture: BackgroundPicture,
  fill: Fill,
  area: Rect,
  index: number
): number {
  const overArtwork = 'overArtwork' in picture.image && picture.image.overArtwork
  const covers =
    area.x <= 0 && area.y <= 0 && area.width >= node.width && area.height >= node.height
  // A fill paints under every layer, so over artwork or a picture placed as one it is a layer.
  if (picture.underPicture) {
    const under = node.fills.slice(0, -1)
    if (covers) graph.updateNode(node.id, { fills: [...under, fill, ...node.fills.slice(-1)] })
    return 0
  }
  if (covers && !overArtwork && index === 0) {
    graph.updateNode(node.id, { fills: [...node.fills, fill] })
    return 0
  }
  const radii = clipRadii(node, picture.clip)
  const clip = insetArea(node, picture.clip)
  const whole =
    area.x === clip.x &&
    area.y === clip.y &&
    area.width === clip.width &&
    area.height === clip.height
  if (!radii || whole) {
    const layer = placeLayer(graph, node, area, [fill], index)
    if (radii) graph.updateNode(layer.id, radii)
    return 1
  }
  // Part of a rounded box: a frame the shape of the box it paints in cuts it to that outline,
  // which the layer itself clips nothing to.
  const outline = placeLayer(graph, node, clip, [], index)
  graph.updateNode(outline.id, radii)
  graph.createNode('RECTANGLE', outline.id, {
    name: 'background image',
    ...area,
    x: area.x - clip.x,
    y: area.y - clip.y,
    fills: [fill]
  })
  return 1
}

/** A repeated picture: its first copy, the box it is clipped to, and the axes it repeats along there. */
interface RepeatedPlacement {
  rect: Rect
  clip: Rect
  repeat: Repeat
}

/**
 * Where a picture repeats, or null when it shows as one copy: it repeats along an axis its
 * `repeat` names unless one copy already spans its clip box that way.
 */
function repeatedPlacement(
  node: SceneNode,
  picture: BackgroundPicture,
  naturalSize: (origin: Rect) => Size
): RepeatedPlacement | null {
  if (!picture.repeat.x && !picture.repeat.y) return null
  const origin = insetArea(node, picture.origin)
  const natural = naturalSize(origin)
  if (natural.width <= 0 || natural.height <= 0) return null
  const placed = pictureRect(
    picture.size,
    picture.position,
    origin,
    natural,
    picture.image.kind !== 'gradient'
  )
  const rect = { ...placed, x: origin.x + placed.x, y: origin.y + placed.y }
  if (rect.width <= 0 || rect.height <= 0) return null
  const clip = insetArea(node, picture.clip)
  const spans = (start: number, size: number, from: number, length: number) =>
    start <= from && start + size >= from + length
  const repeat = {
    x: picture.repeat.x && !spans(rect.x, rect.width, clip.x, clip.width),
    y: picture.repeat.y && !spans(rect.y, rect.height, clip.y, clip.height)
  }
  return repeat.x || repeat.y ? { rect, clip, repeat } : null
}

/**
 * Where the copies of a picture repeated along one axis start, and how far they reach to cover
 * the clip box: from the copy at or before the clip's start, in step with the first copy. One
 * that does not repeat that way is its one copy.
 */
function tileSpan(start: number, size: number, from: number, length: number, repeats: boolean) {
  if (!repeats) return { start, length: size }
  const first = start - Math.ceil((start - from) / size) * size
  return { start: first, length: from + length - first }
}

/**
 * Repeats a picture as a pattern, as Figma's pattern fills tile a layer: a frame where it is
 * clipped holds a layer filled with a pattern of one copy of the picture, from where the copies
 * start, and that copy, out of view, as the pattern's source. SVG is drawn into its copy by the
 * caller, as `artwork`. A mask's frame is the alpha mask, under the background and children.
 */
function placePattern(
  graph: SceneGraph,
  node: SceneNode,
  picture: BackgroundPicture,
  { rect, clip, repeat }: RepeatedPlacement,
  index: number,
  artwork: BackgroundArtwork[]
): number {
  const { image } = picture
  const across = tileSpan(rect.x, rect.width, clip.x, clip.width, repeat.x)
  const down = tileSpan(rect.y, rect.height, clip.y, clip.height, repeat.y)
  const isMask = image.kind === 'mask'
  if (clip.width <= 0 || clip.height <= 0) {
    if (isMask) placeMask(graph, node, null)
    return isMask ? 2 : 0
  }
  const whole = { x: 0, y: 0, width: rect.width, height: rect.height }
  const copy = image.kind === 'svg' ? null : pictureFill(image, whole, whole)
  // A gradient that cannot be read repeats nothing.
  if (image.kind !== 'svg' && !copy) return 0
  if (isMask) liftBackground(graph, node, 0, true)
  const frame = placeLayer(graph, node, clip, [], isMask ? 0 : index, isMask ? 'mask' : undefined)
  // The pattern is cut to the outline of the box it paints in, which the layer itself clips
  // nothing to.
  const radii = clipRadii(node, picture.clip)
  if (radii) graph.updateNode(frame.id, radii)
  if (isMask) graph.updateNode(frame.id, { isMask: true, maskType: 'ALPHA' })
  const pattern = graph.createNode('FRAME', frame.id, {
    name: 'pattern',
    x: across.start - clip.x,
    y: down.start - clip.y,
    width: across.length,
    height: down.length,
    fills: [],
    clipsContent: true
  })
  // Left of the pattern's layer, which clips it, so only the pattern shows it.
  const source = graph.createNode(image.kind === 'svg' ? 'FRAME' : 'RECTANGLE', pattern.id, {
    name: 'picture',
    x: -rect.width,
    y: 0,
    width: rect.width,
    height: rect.height,
    // The whole image over the copy, stretched to the size CSS draws it at.
    fills: copy ? [copy] : [],
    clipsContent: true
  })
  graph.updateNode(pattern.id, { fills: [patternFill(source.id)] })
  if (image.kind === 'svg') {
    artwork.push({ frameId: source.id, markup: image.markup, picture: whole, prune: false })
  }
  return isMask ? 2 : 1
}

/**
 * The corner radii of the box `insets` inside a layer's edges, as the layer rounds it: its own
 * radii as they draw, fitted to its box, less how far in the box is at each corner, as CSS
 * shapes a padding or content box inside a rounded border. Null for a box with square corners.
 */
function clipRadii(node: SceneNode, insets: ContentInsets) {
  const [topLeft, topRight, bottomRight, bottomLeft] = nodeCornerRadii(node)
  const inside = (radius: number, a: number, b: number) => Math.max(0, radius - Math.max(a, b))
  const topLeftRadius = inside(topLeft, insets.top, insets.left)
  const topRightRadius = inside(topRight, insets.top, insets.right)
  const bottomRightRadius = inside(bottomRight, insets.bottom, insets.right)
  const bottomLeftRadius = inside(bottomLeft, insets.bottom, insets.left)
  const radii = [topLeftRadius, topRightRadius, bottomRightRadius, bottomLeftRadius]
  if (radii.every((radius) => radius === 0)) return null
  const independentCorners = radii.some((radius) => radius !== topLeftRadius)
  return {
    cornerRadius: independentCorners ? 0 : topLeftRadius,
    topLeftRadius,
    topRightRadius,
    bottomRightRadius,
    bottomLeftRadius,
    independentCorners
  }
}

function patternFill(sourceNodeId: string): Fill {
  return { type: 'PATTERN', sourceNodeId, color: TRANSPARENT, opacity: 1, visible: true }
}

/**
 * Masks a layer's background, border, and children with a raster image's alpha, as `mask-image`
 * does: the image becomes an alpha mask under everything the layer holds, its background and
 * border a layer of their own above the mask, so the mask clips them too. The mask is the image
 * in `placed`, cropped or tiled; without one it shows nothing, and hides the whole layer.
 */
function placeMask(
  graph: SceneGraph,
  node: SceneNode,
  placed: { area: Rect; fill: Fill } | null
): void {
  liftBackground(graph, node, 0, true)
  const whole = { x: 0, y: 0, width: node.width, height: node.height }
  const mask = placeLayer(
    graph,
    node,
    placed?.area ?? whole,
    placed ? [placed.fill] : [],
    0,
    'mask'
  )
  graph.updateNode(mask.id, { isMask: true, maskType: 'ALPHA' })
}

/**
 * A layer behind `parent`'s children at `area` for a picture: a rectangle filled with it, or a
 * frame that clips the artwork drawn into it.
 */
function placeLayer(
  graph: SceneGraph,
  parent: SceneNode,
  area: Rect,
  fills: Fill[],
  index: number,
  name = 'background image'
): SceneNode {
  const layer = graph.createNode(fills.length > 0 ? 'RECTANGLE' : 'FRAME', parent.id, {
    name,
    ...area,
    fills,
    ...(fills.length === 0 && { clipsContent: true }),
    layoutPositioning: parent.layoutMode === 'NONE' ? 'AUTO' : 'ABSOLUTE'
  })
  graph.insertChildAt(layer.id, parent.id, index)
  return layer
}
