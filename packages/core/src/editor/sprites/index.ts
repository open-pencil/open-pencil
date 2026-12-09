import type { EditorContext } from '#core/editor/types'

import { createPixelDrawActions } from './draw'
import { createSpriteFrameActions } from './frames'

export type { PixelStrokeMode } from './draw'

/** Commands on pixel-art sprites: showing their frames and drawing their pixels. */
export function createSpriteActions(ctx: EditorContext) {
  const frames = createSpriteFrameActions(ctx)
  return { ...frames, ...createPixelDrawActions(ctx, frames.showSpriteFrame) }
}
