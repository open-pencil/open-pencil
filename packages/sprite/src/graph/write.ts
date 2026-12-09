import {
  ASE_HEADER_FLAGS,
  ASE_LAYER_FLAGS,
  ASE_TAG_DIRECTIONS,
  type AseCel,
  type AseCelContent,
  type AseColorDepth,
  type AseFile,
  type AseFrame,
  type AseLayer,
  type AseTag
} from '#sprite/ase/model'
import { SpriteFileError } from '#sprite/errors'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  isSprite,
  readSprite,
  shownPixelLayer,
  spriteLayers,
  SPRITE_TAG_DIRECTIONS,
  type PixelCel,
  type PixelLayer,
  type SpriteData
} from '@open-pencil/scene-graph/sprite'

import { aseBlendMode } from './blend'
import { rgbaToCel, type PaletteContext } from './pixels'
import { decodeIndexPNG, decodeRGBAPNG } from './png'
import {
  readCelSource,
  readLayerSource,
  readSpriteSource,
  type AseLayerSource,
  type AseSpriteSource
} from './source'

const DEPTHS = { RGBA: 32, GRAYSCALE: 16, INDEXED: 8 } as const satisfies Record<
  SpriteData['colorMode'],
  AseColorDepth
>

/** A layer as the file writes it. */
interface WrittenLayer {
  node: SceneNode
  layer: PixelLayer
  source: AseLayerSource | null
  depth: number
  /** A tilemap layer whose cels all still draw their tiles; any other writes images. */
  tilemap: boolean
}

/** The frames that draw sprites in a document, in page order; a sprite inside one is its own. */
export function documentSprites(graph: SceneGraph): SceneNode[] {
  const sprites: SceneNode[] = []
  const visit = (id: string) => {
    for (const node of graph.getChildren(id)) {
      if (isSprite(node)) sprites.push(node)
      else visit(node.id)
    }
  }
  for (const page of graph.getPages()) visit(page.id)
  return sprites
}

/** The one sprite a pixel document saves; a document with none or several cannot be one file. */
export function aseFromSpriteGraph(graph: SceneGraph): AseFile {
  const sprites = documentSprites(graph)
  const sprite = sprites.at(0)
  if (!sprite) throw new SpriteFileError('The document has no sprite to save')
  if (sprites.length > 1) {
    throw new SpriteFileError(
      `An .aseprite file holds one sprite; the document has ${sprites.length}`
    )
  }
  return aseFromSprite(graph, sprite)
}

/** The file a sprite writes as, with the frame it shows taken from what its layers draw. */
export function aseFromSprite(graph: SceneGraph, spriteNode: SceneNode): AseFile {
  const sprite = readSprite(spriteNode)
  if (!sprite) throw new SpriteFileError(`${spriteNode.name} is not a sprite`)
  const source = readSpriteSource(sprite.source)
  const depth = DEPTHS[sprite.colorMode]
  const flags = source?.flags ?? ASE_HEADER_FLAGS.layerOpacity | ASE_HEADER_FLAGS.groupBlending
  const layers = spriteLayers(graph, spriteNode.id).map(
    ({ node, layer, depth: level }): WrittenLayer => {
      const shown = shownPixelLayer(spriteNode, sprite, node, layer)
      return {
        node,
        layer: shown,
        source: readLayerSource(layer.source),
        depth: level,
        tilemap:
          shown.kind === 'TILEMAP' &&
          shown.cels.every((cel) => cel.link !== undefined || readCelSource(cel.source)?.tilemap)
      }
    }
  )
  const palette = sprite.palette.map(({ color, name }) => ({ color, name: name ?? null }))
  const context: PaletteContext = { palette, transparentIndex: sprite.transparentIndex }
  return {
    width: sprite.width,
    height: sprite.height,
    colorDepth: depth,
    flags,
    speed: source?.speed ?? 100,
    transparentIndex: sprite.transparentIndex,
    pixelWidth: sprite.pixelRatio.width,
    pixelHeight: sprite.pixelRatio.height,
    grid: sprite.grid,
    layers: layers.map((entry) => aseLayer(entry, flags)),
    frames: sprite.frames.map((duration, frame) =>
      aseFrame(graph, layers, frame, duration, depth, context, source)
    ),
    tags: sprite.tags.map((tag, index) => aseTag(tag, source?.tagUserData[index] ?? null)),
    palette,
    // A new sprite is sRGB, as Aseprite writes one; an opened file keeps what it had, even none.
    colorProfile: source ? source.colorProfile : { type: 'srgb', flags: 0, gamma: 0, icc: null },
    externalFiles: source?.externalFiles ?? [],
    slices: source?.slices ?? [],
    tilesets: source?.tilesets ?? [],
    userData: source?.userData ?? null
  }
}

/** The layer's flags: visible and editable as the layer is now, the rest as the file had them. */
function layerFlags({ node, source }: WrittenLayer): number {
  const shown =
    (node.visible ? ASE_LAYER_FLAGS.visible : 0) | (node.locked ? 0 : ASE_LAYER_FLAGS.editable)
  return ((source?.flags ?? 0) & ~(ASE_LAYER_FLAGS.visible | ASE_LAYER_FLAGS.editable)) | shown
}

/**
 * The layer's blend mode and opacity. A group in a file whose groups do not blend keeps what the
 * file had, and a layer still drawing as Normal keeps a blend mode it could not draw.
 */
function layerBlending(
  { node, layer, source }: WrittenLayer,
  flags: number
): Pick<AseLayer, 'blendMode' | 'opacity'> {
  if (layer.kind === 'GROUP' && (flags & ASE_HEADER_FLAGS.groupBlending) === 0) {
    return { blendMode: 'normal', opacity: source?.opacity ?? 255 }
  }
  const kept = source?.blendMode && node.blendMode === 'NORMAL' ? source.blendMode : null
  return {
    blendMode: kept ?? aseBlendMode(node.blendMode),
    opacity: Math.round(node.opacity * 255)
  }
}

function layerType({ layer, tilemap }: WrittenLayer): AseLayer['type'] {
  if (layer.kind === 'GROUP') return 'group'
  return tilemap ? 'tilemap' : 'image'
}

function aseLayer(entry: WrittenLayer, flags: number): AseLayer {
  const { node, source, depth, tilemap } = entry
  return {
    flags: layerFlags(entry),
    type: layerType(entry),
    childLevel: depth,
    defaultWidth: source?.defaultWidth ?? 0,
    defaultHeight: source?.defaultHeight ?? 0,
    ...layerBlending(entry, flags),
    name: node.name,
    tilesetIndex: tilemap ? (source?.tilesetIndex ?? 0) : null,
    uuid: source?.uuid ?? null,
    userData: source?.userData ?? null
  }
}

function aseTag(tag: SpriteData['tags'][number], userData: AseTag['userData']): AseTag {
  const color = tag.color ?? { r: 0, g: 0, b: 0, a: 255 }
  return {
    from: tag.from,
    to: tag.to,
    direction: ASE_TAG_DIRECTIONS[SPRITE_TAG_DIRECTIONS.indexOf(tag.direction)] ?? 'forward',
    repeat: tag.repeat,
    color: { r: color.r, g: color.g, b: color.b },
    name: tag.name,
    // Only a tag that had user data writes it; its color is in the tag for every reader.
    userData: userData ? { ...userData, color: tag.color ?? userData.color } : null
  }
}

function aseFrame(
  graph: SceneGraph,
  layers: WrittenLayer[],
  frame: number,
  duration: number,
  depth: AseColorDepth,
  context: PaletteContext,
  source: AseSpriteSource | null
): AseFrame {
  const cels = layers.flatMap((entry, layerIndex) => {
    const cel = entry.layer.cels.find((candidate) => candidate.frame === frame)
    return cel ? [aseCel(graph, entry, layerIndex, cel, depth, context)] : []
  })
  const unknownChunks = (source?.unknownChunks ?? [])
    .filter((chunk) => chunk.frame === frame)
    .map(({ type, data }) => ({ type, data }))
  return { duration, cels, unknownChunks }
}

function aseCel(
  graph: SceneGraph,
  entry: WrittenLayer,
  layerIndex: number,
  cel: PixelCel,
  depth: AseColorDepth,
  context: PaletteContext
): AseCel {
  const source = readCelSource(cel.source)
  return {
    layerIndex,
    x: cel.x,
    y: cel.y,
    opacity: Math.round(cel.opacity * 255),
    zIndex: cel.zIndex ?? 0,
    content: celContent(graph, entry, cel, depth, context),
    extra: source?.extra ?? null,
    userData: source?.userData ?? null
  }
}

function celContent(
  graph: SceneGraph,
  entry: WrittenLayer,
  cel: PixelCel,
  depth: AseColorDepth,
  context: PaletteContext
): AseCelContent {
  if (cel.link !== undefined) return { type: 'linked', frame: cel.link }
  const tilemap = entry.tilemap ? readCelSource(cel.source)?.tilemap : null
  if (tilemap) return { type: 'tilemap', tilemap }
  const image = cel.image === undefined ? undefined : graph.images.get(cel.image)
  if (!image) throw new SpriteFileError(`A cel of ${entry.node.name} has no image`)
  const indices = depth === 8 && cel.indices ? graph.images.get(cel.indices) : undefined
  if (indices) {
    const decoded = decodeIndexPNG(indices)
    return {
      type: 'image',
      image: { width: decoded.width, height: decoded.height, pixels: decoded.indices }
    }
  }
  const rgba = decodeRGBAPNG(image)
  const background = ((entry.source?.flags ?? 0) & ASE_LAYER_FLAGS.background) !== 0
  return {
    type: 'image',
    image: {
      width: rgba.width,
      height: rgba.height,
      pixels: rgbaToCel(rgba.pixels, depth, context, background)
    }
  }
}
