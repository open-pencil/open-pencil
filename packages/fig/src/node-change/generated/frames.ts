import type { NodeType } from '@open-pencil/scene-graph'

/**
 * The generated frame types Figma has no record for, written as a frame with their sublayers as
 * its children instead of through a codec: a spec and a code instance, marked by their `nodeType`
 * plugin data.
 */
export const GENERATED_FRAMES_WRITTEN_AS_FRAMES: ReadonlySet<NodeType> = new Set<NodeType>([
  'SPEC',
  'COMPONENT_RENDER'
])
