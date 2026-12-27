import { getNodeEditCapability, ReadOnlyLibraryDefinitionError } from '#core/editor/capabilities'
import type { FigmaAPI } from '#core/figma-api'
import { graphOf } from '#core/figma-api/graph'
import type { FigmaNodeProxy } from '#core/figma-api/proxy'

const IMAGE_TARGET_TYPES: ReadonlySet<FigmaNodeProxy['type']> = new Set([
  'FRAME',
  'SLOT',
  'RECTANGLE',
  'ROUNDED_RECTANGLE',
  'ELLIPSE',
  'STAR',
  'POLYGON',
  'VECTOR',
  'BOOLEAN_OPERATION',
  'COMPONENT',
  'INSTANCE'
])

/** Why `node` cannot take an image fill, or `null` when it can. */
function targetProblem(node: FigmaNodeProxy): string | null {
  if (!IMAGE_TARGET_TYPES.has(node.type)) {
    return `"${node.name}" (${node.type}) is not a suitable image target`
  }
  if (node.type === 'VECTOR' && (node.vectorNetwork.regions?.length ?? 0) === 0) {
    return `"${node.name}" has no closed vector regions — use closed area geometry`
  }
  if (node.type !== 'BOOLEAN_OPERATION' && node.children.length > 0) {
    return `"${node.name}" has children — use a leaf image placeholder`
  }
  return null
}

/**
 * The layer `id` names if an image can fill it: a leaf placeholder or closed area geometry, never
 * text, an open line, or a container whose children must stay visible. Otherwise why not.
 */
export function imageTarget(
  figma: FigmaAPI,
  id: string
): { node: FigmaNodeProxy } | { failed: { id: string; error: string } } {
  const node = figma.getNodeById(id)
  if (!node) return { failed: { id, error: 'Not found' } }
  const problem = targetProblem(node)
  if (problem) return { failed: { id, error: problem } }
  // A library's own layer refuses the fill, so it is refused before anything is fetched for it.
  const capability = getNodeEditCapability(graphOf(figma), id)
  if (!capability.editable) {
    const refusal = new ReadOnlyLibraryDefinitionError(capability.libraryId, capability.assetKey)
    return { failed: { id, error: refusal.message } }
  }
  return { node }
}
