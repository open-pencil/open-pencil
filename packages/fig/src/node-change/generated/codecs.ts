import type { NodeType } from '@open-pencil/scene-graph'

import type { GeneratedFrameCodec } from './codec'
import { CONNECTOR_CODEC } from './connector'
import { SHAPE_WITH_TEXT_CODEC } from './shape-with-text'
import { STICKY_CODEC } from './sticky'

/** Each generated frame type's codec; a type without one is written as a plain frame. */
const GENERATED_FRAME_CODECS: Partial<Record<NodeType, GeneratedFrameCodec>> = {
  SHAPE_WITH_TEXT: SHAPE_WITH_TEXT_CODEC,
  STICKY: STICKY_CODEC,
  CONNECTOR: CONNECTOR_CODEC
}

/**
 * The generated frame types Figma has no record for, written as a frame with their sublayers as
 * its children instead of through a codec: a spec and a code instance, marked by their `nodeType`
 * plugin data.
 */
export const GENERATED_FRAMES_WRITTEN_AS_FRAMES: ReadonlySet<NodeType> = new Set<NodeType>([
  'SPEC',
  'COMPONENT_RENDER'
])

export function generatedFrameCodec(type: NodeType): GeneratedFrameCodec | undefined {
  return GENERATED_FRAME_CODECS[type]
}

export type { GeneratedFrameCodec } from './codec'
