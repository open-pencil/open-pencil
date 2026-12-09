import {
  ASE_HEADER_FLAGS,
  ASE_LAYER_FLAGS,
  ASE_TAG_DIRECTIONS,
  type AseCel,
  type AseColorDepth,
  type AseFile,
  type AseImage,
  type AseLayer
} from '#sprite/ase/model'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { computeImageHash } from '@open-pencil/scene-graph/images'
import { OPEN_PENCIL_PLUGIN_DATA, pluginDataEntry } from '@open-pencil/scene-graph/plugin-data'
import {
  layerFieldsAt,
  SPRITE_TAG_DIRECTIONS,
  type PixelCel,
  type PixelLayer,
  type SpriteColorMode,
  type SpriteData,
  type SpriteTag
} from '@open-pencil/scene-graph/sprite'

import { ASE_BLEND_MODE_DRAWN } from './blend'
import { celToRGBA, renderTilemap, type PaletteContext } from './pixels'
import { encodeIndexPNG, encodeRGBAPNG } from './png'
import { celSourceJSON, layerSourceJSON, spriteSourceJSON } from './source'

const COLOR_MODES: Readonly<Record<AseColorDepth, SpriteColorMode>> = {
  32: 'RGBA',
  16: 'GRAYSCALE',
  8: 'INDEXED'
}

export interface SpriteGraphOptions {
  /** The sprite's name, such as its file's; `Sprite` by default. */
  name?: string
}

/** A pixel document holding the sprite an `.aseprite` file holds, on its first page. */
export function spriteGraphFromAse(file: AseFile, options: SpriteGraphOptions = {}): SceneGraph {
  const graph = new SceneGraph()
  graph.documentKind = 'pixel'
  const [page] = graph.getPages()
  createSpriteFromAse(graph, page.id, file, options)
  return graph
}

function storeImage(graph: SceneGraph, png: Uint8Array): string {
  const hash = computeImageHash(png)
  graph.images.set(hash, png)
  return hash
}

function spriteData(file: AseFile): SpriteData {
  return {
    width: file.width,
    height: file.height,
    frames: file.frames.map((frame) => frame.duration),
    frame: 0,
    colorMode: COLOR_MODES[file.colorDepth],
    transparentIndex: file.transparentIndex,
    palette: file.palette.map(({ color, name }) => (name === null ? { color } : { color, name })),
    tags: file.tags.map((tag): SpriteTag => ({
      name: tag.name,
      from: tag.from,
      to: tag.to,
      direction: SPRITE_TAG_DIRECTIONS[ASE_TAG_DIRECTIONS.indexOf(tag.direction)] ?? 'FORWARD',
      repeat: tag.repeat,
      // Newer files keep a tag's color in its user data, older ones in the tag.
      color: tag.userData?.color ?? { ...tag.color, a: 255 }
    })),
    // A zero in either side of the ratio means square pixels.
    pixelRatio: {
      width: file.pixelWidth || 1,
      height: file.pixelHeight || 1
    },
    grid: file.grid,
    source: spriteSourceJSON({
      flags: file.flags,
      speed: file.speed,
      colorProfile: file.colorProfile,
      externalFiles: file.externalFiles,
      slices: file.slices,
      tilesets: file.tilesets,
      userData: file.userData,
      tagUserData: file.tags.map((tag) => tag.userData),
      unknownChunks: file.frames.flatMap((frame, index) =>
        frame.unknownChunks.map((chunk) => ({ frame: index, ...chunk }))
      )
    })
  }
}

/** Opacity and blending count for groups only when the header says they do. */
function groupBlends(file: AseFile): boolean {
  return (file.flags & ASE_HEADER_FLAGS.groupBlending) !== 0
}

function layerOpacity(file: AseFile, layer: AseLayer): number {
  if (layer.type === 'group' && !groupBlends(file)) return 1
  return file.flags & ASE_HEADER_FLAGS.layerOpacity ? layer.opacity / 255 : 1
}

/** The cels of every frame for one layer, their images stored in the document. */
function layerCels(graph: SceneGraph, file: AseFile, layerIndex: number): PixelCel[] {
  const layer = file.layers.at(layerIndex)
  if (!layer || layer.type === 'group') return []
  const context: PaletteContext = { palette: file.palette, transparentIndex: file.transparentIndex }
  const background = (layer.flags & ASE_LAYER_FLAGS.background) !== 0
  return file.frames.flatMap((frame, frameIndex) =>
    frame.cels
      .filter((cel) => cel.layerIndex === layerIndex)
      .map((cel) => pixelCel(graph, file, cel, frameIndex, context, background))
  )
}

function pixelCel(
  graph: SceneGraph,
  file: AseFile,
  cel: AseCel,
  frame: number,
  context: PaletteContext,
  background: boolean
): PixelCel {
  const { content } = cel
  const tilemap = content.type === 'tilemap' ? content.tilemap : null
  const source = celSourceJSON({ extra: cel.extra, userData: cel.userData, tilemap })
  const placed: PixelCel = {
    frame,
    x: cel.x,
    y: cel.y,
    width: 0,
    height: 0,
    opacity: cel.opacity / 255
  }
  if (cel.zIndex !== 0) placed.zIndex = cel.zIndex
  if (source) placed.source = source
  if (content.type === 'linked') return { ...placed, link: content.frame }
  const layer = file.layers.at(cel.layerIndex)
  const image: AseImage =
    content.type === 'image'
      ? content.image
      : renderTilemap(
          content.tilemap,
          file.tilesets[layer?.tilesetIndex ?? -1],
          file.colorDepth,
          file.transparentIndex
        )
  const rgba = celToRGBA(image, file.colorDepth, context, background)
  const hash = storeImage(
    graph,
    encodeRGBAPNG({ width: image.width, height: image.height, pixels: rgba })
  )
  const drawn: PixelCel = { ...placed, width: image.width, height: image.height, image: hash }
  if (file.colorDepth === 8) {
    drawn.indices = storeImage(graph, encodeIndexPNG(image.width, image.height, image.pixels))
  }
  return drawn
}

const LAYER_KINDS = {
  image: 'IMAGE',
  group: 'GROUP',
  tilemap: 'TILEMAP'
} as const satisfies Record<AseLayer['type'], PixelLayer['kind']>

function pixelLayer(file: AseFile, layer: AseLayer, cels: PixelCel[]): PixelLayer {
  const kind = LAYER_KINDS[layer.type]
  const { blendMode } = layer
  const unmapped = blendMode === 'subtract' || blendMode === 'divide' ? blendMode : null
  return {
    kind,
    cels,
    source: layerSourceJSON({
      flags: layer.flags,
      defaultWidth: layer.defaultWidth,
      defaultHeight: layer.defaultHeight,
      uuid: layer.uuid,
      userData: layer.userData,
      tilesetIndex: layer.tilesetIndex,
      blendMode: unmapped,
      opacity: layer.type === 'group' && !groupBlends(file) ? layer.opacity : null
    })
  }
}

/**
 * Adds the sprite an `.aseprite` file holds to `parentId`: a frame the size of its canvas, holding
 * a rectangle per image or tilemap layer and a frame per group, showing the first frame.
 */
export function createSpriteFromAse(
  graph: SceneGraph,
  parentId: string,
  file: AseFile,
  options: SpriteGraphOptions = {}
): SceneNode {
  const sprite = spriteData(file)
  const spriteNode = graph.createNode('FRAME', parentId, {
    name: options.name ?? 'Sprite',
    width: file.width,
    height: file.height,
    clipsContent: true,
    fills: [],
    pluginData: [pluginDataEntry(OPEN_PENCIL_PLUGIN_DATA.sprite, sprite)]
  })
  // The layer a child at each depth belongs to; a file that skips a level nests in the deepest.
  const parents: string[] = [spriteNode.id]
  file.layers.forEach((layer, index) => {
    const parentId = parents[Math.min(layer.childLevel, parents.length - 1)] ?? spriteNode.id
    const data = pixelLayer(file, layer, layerCels(graph, file, index))
    const group = layer.type === 'group'
    // A group spans the canvas; a layer covers its cel of the frame shown.
    const placement = group
      ? { width: file.width, height: file.height, fills: [], clipsContent: false }
      : layerFieldsAt(spriteNode, sprite, data, 0)
    const node = graph.createNode(group ? 'FRAME' : 'RECTANGLE', parentId, {
      name: layer.name,
      visible: (layer.flags & ASE_LAYER_FLAGS.visible) !== 0,
      locked: (layer.flags & ASE_LAYER_FLAGS.editable) === 0,
      opacity: layerOpacity(file, layer),
      blendMode:
        group && !groupBlends(file) ? 'PASS_THROUGH' : ASE_BLEND_MODE_DRAWN[layer.blendMode],
      ...placement,
      pluginData: [pluginDataEntry(OPEN_PENCIL_PLUGIN_DATA.pixelLayer, data)]
    })
    parents.length = Math.min(layer.childLevel, parents.length - 1) + 1
    if (group) parents.push(node.id)
  })
  return spriteNode
}
