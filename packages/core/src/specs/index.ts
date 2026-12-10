import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { SPEC_WIDTH, specFrameFields } from '@open-pencil/scene-graph/generated'

export { SPEC_PROSE_KINDS } from './blocks'
export {
  appendSpecBlock,
  assertSpecMarkdownLength,
  blockLayerMarkdown,
  drawSpecBlocks,
  queueSpecBlocks,
  readSpecMarkdown,
  recordBlockMarkdown,
  recordedSpecMarkdown,
  redrawSpecBlock,
  renderSpecMarkdown,
  replaceSpecBlocks,
  type ReplacedSpecBlock,
  specBlockOf,
  specBlockState
} from './layers'
export {
  parseSpecBlock,
  parseSpecBlocks,
  SPEC_INSTANCE_COMPONENT,
  specBlockLines,
  type SpecBlockLines,
  type ParsedSpecBlock
} from './parse'

/** A new, empty spec; draw its Markdown with `renderSpecMarkdown` and lay it out. */
export function createSpecNode(
  graph: SceneGraph,
  parentId: string,
  props: Partial<SceneNode> = {}
): SceneNode {
  return graph.createNode('SPEC', parentId, {
    name: 'Spec',
    width: SPEC_WIDTH,
    height: 1,
    ...specFrameFields(),
    ...props
  })
}

/**
 * The Markdown with `oldText` replaced by `newText`, as a file edit replaces a string: `oldText`
 * must occur exactly once, and the error says how often it occurs when it does not.
 */
export function replaceInMarkdown(markdown: string, oldText: string, newText: string): string {
  if (oldText === '') throw new Error('old_string is empty; give the text to replace')
  const first = markdown.indexOf(oldText)
  if (first === -1) throw new Error('old_string is not in the spec; read it with get_spec first')
  if (markdown.includes(oldText, first + 1))
    throw new Error(
      'old_string occurs more than once in the spec; include more of the text around it'
    )
  return markdown.slice(0, first) + newText + markdown.slice(first + oldText.length)
}
export { exportSpecBundle, type SpecBundleImage } from './bundle'
export { rebaseEdit } from './merge'
export { streamingSpecMarkdown } from './stream'
export { specComponents, specInstanceComponents, type SpecComponent } from './components'
export {
  SPEC_TOKEN_FIELD,
  specTokenRef,
  specTokenVariables,
  tokenOf,
  type SpecTokenVariable
} from './tokens/inline'
export { redrawSpecTokens, type TokenRedrawOptions } from './tokens/redraw'
export { SPEC_BLOCK_TYPES, specBlockType, type SpecBlockType, type SpecInsertion } from './edit'
