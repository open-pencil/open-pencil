import type { SceneGraph } from '../graph'
import { pluginDataEntry } from '../plugin-data/field'
import { OPEN_PENCIL_PLUGIN_DATA } from '../plugin-data/fields'
import type { Size } from '../primitives'
import type { SceneNode } from '../types'
import { layerFieldsAt } from './frames'
import type { PixelLayer, SpriteData } from './model'

/** A new sprite's canvas, as Aseprite starts one: 32 by 32. */
export const DEFAULT_SPRITE_SIZE = { width: 32, height: 32 } as const
/** A new frame's duration in milliseconds, as Aseprite starts one. */
export const DEFAULT_FRAME_DURATION = 100

/** An empty RGBA sprite in `parentId`: one frame and one transparent layer, `Layer 1`. */
export function createSprite(
  graph: SceneGraph,
  parentId: string,
  size: Size = DEFAULT_SPRITE_SIZE
): SceneNode {
  const sprite: SpriteData = {
    width: size.width,
    height: size.height,
    frames: [DEFAULT_FRAME_DURATION],
    frame: 0,
    colorMode: 'RGBA',
    transparentIndex: 0,
    palette: [],
    tags: [],
    pixelRatio: { width: 1, height: 1 },
    grid: { x: 0, y: 0, width: 16, height: 16 }
  }
  const spriteNode = graph.createNode('FRAME', parentId, {
    name: 'Sprite',
    width: size.width,
    height: size.height,
    clipsContent: true,
    fills: [],
    pluginData: [pluginDataEntry(OPEN_PENCIL_PLUGIN_DATA.sprite, sprite)]
  })
  const layer: PixelLayer = { kind: 'IMAGE', cels: [] }
  graph.createNode('RECTANGLE', spriteNode.id, {
    name: 'Layer 1',
    ...layerFieldsAt(spriteNode, sprite, layer, 0),
    pluginData: [pluginDataEntry(OPEN_PENCIL_PLUGIN_DATA.pixelLayer, layer)]
  })
  return spriteNode
}
