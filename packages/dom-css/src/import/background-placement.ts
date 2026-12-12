import type { Fill, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { TRANSPARENT } from '@open-pencil/scene-graph/constants'
import { dimension, splitCSSValue } from '@open-pencil/scene-graph/css'
import type { Matrix, Rect, Size, Vector } from '@open-pencil/scene-graph/primitives'

import type { ContentInsets } from './box'
import type { BackgroundPicture } from './image-fills'
import { liftBackground } from './stacking'

/** A length or percentage of `total`, as one value of `background-size` or `-position` gives. */
function lengthOf(value: string | undefined, total: number): number | null {
  const parsed = value ? dimension(value) : null
  if (!parsed) return null
  if (parsed.unit === '%') return (total * parsed.number) / 100
  return parsed.unit === 'px' || parsed.unit === '' ? parsed.number : null
}

/** The size `background-size` draws a picture of `natural` size at in `box`. */
function pictureSize(size: string, box: Size, natural: Size): Size {
  const sizing = size.trim().toLowerCase()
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

/** Where `background-position` puts a picture of `size` in `box`: a percentage of the room left. */
function pictureOffset(position: string, box: Size, size: Size): Vector {
  const [across = '50%', down = '50%'] = splitCSSValue(position.trim().toLowerCase()).map(
    (value) => POSITION_KEYWORDS[value] ?? value
  )
  const along = (value: string, room: number, total: number) => {
    const parsed = dimension(value)
    if (parsed?.unit === '%') return (room * parsed.number) / 100
    return lengthOf(value, total) ?? room / 2
  }
  return {
    x: along(across, box.width - size.width, box.width),
    y: along(down, box.height - size.height, box.height)
  }
}

/**
 * Where `background-size` and `background-position`, or their `mask-` twins, put a picture of
 * `natural` size in `box`, from the box's top left.
 */
export function pictureRect(size: string, position: string, box: Size, natural: Size): Rect {
  const drawn = pictureSize(size, box, natural)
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
  const size = pictureSize(picture.size, origin, natural)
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
 * children. A picture repeated at its own size tiles the box it is clipped to. Returns the artwork.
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

/** Whether a picture repeats at its own size, so it covers its clip box wherever it starts. */
function tiled(image: BackgroundPicture['image']): boolean {
  if (image.kind === 'mask') return image.tile
  return image.kind === 'raster' && image.overArtwork?.tile === true
}

/**
 * Places one picture in `node`, the layers before it holding `index` pictures already, and
 * returns how many layers it added there.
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
  if (image.kind !== 'svg' && tiled(image)) {
    const clip = insetArea(node, picture.clip)
    const fill = tileFill(image.imageHash)
    if (image.kind === 'mask') {
      placeMask(graph, node, clip.width > 0 && clip.height > 0 ? { area: clip, fill } : null)
      return 2
    }
    placeLayer(graph, node, clip, [fill], index)
    return 1
  }
  const placement = pictureArea(node, picture, (origin) =>
    image.kind === 'svg' ? svgSize(image.markup, origin) : image
  )
  if (!placement) {
    // A mask that shows nowhere hides the whole box.
    if (image.kind === 'mask') placeMask(graph, node, null)
    return image.kind === 'mask' ? 2 : 0
  }
  const { rect, area } = placement
  if (image.kind === 'svg') {
    const frame = placeLayer(graph, node, area, [], index)
    const at = { ...rect, x: rect.x - area.x, y: rect.y - area.y }
    artwork.push({ frameId: frame.id, markup: image.markup, picture: at })
    return 1
  }
  const fill = cropFill(image.imageHash, cropTransform(area, rect))
  if (image.kind === 'mask') {
    placeMask(graph, node, { area, fill })
    return 2
  }
  const covers =
    area.x <= 0 && area.y <= 0 && area.width >= node.width && area.height >= node.height
  if (covers && !image.overArtwork) {
    graph.updateNode(node.id, { fills: [...node.fills, fill] })
    return 0
  }
  placeLayer(graph, node, area, [fill], index)
  return 1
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

function tileFill(imageHash: string): Fill {
  return {
    type: 'IMAGE',
    imageHash,
    imageScaleMode: 'TILE',
    color: TRANSPARENT,
    opacity: 1,
    visible: true
  }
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
