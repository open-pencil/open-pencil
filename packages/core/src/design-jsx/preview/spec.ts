import { node, SPEC_ELEMENT } from '@open-pencil/design-jsx'
import type { SceneGraph } from '@open-pencil/scene-graph'

import type { RenderPlacementInput } from '#core/design-jsx/placement'

import { stageJSXPreview, type StagedJSXPreview } from './stage'

/** A new spec's Markdown and where `create_spec` places it. */
export interface NewSpecPreview {
  markdown: string
  parent?: string
  x?: number
  y?: number
  width?: number
}

/** The Markdown `set_spec` writes in place of a spec's. */
export interface SpecMarkdownPreview {
  id: string
  markdown: string
}

/**
 * Stage Markdown a spec tool is writing as `<Spec>`: a new spec where `create_spec` places one,
 * or a spec of the same width and place standing in for the one `set_spec` rewrites. Null for a
 * spec ID that names no spec.
 */
export async function stageSpecPreview(
  source: SceneGraph,
  input: NewSpecPreview | SpecMarkdownPreview,
  pageId: string,
  signal?: AbortSignal
): Promise<StagedJSXPreview | null> {
  let width: number | undefined
  let placement: RenderPlacementInput
  if ('id' in input) {
    const spec = source.getNode(input.id)
    if (spec?.type !== 'SPEC') return null
    width = spec.width
    placement = { replace_id: spec.id }
  } else {
    // create_spec places a spec at the parent's origin unless told where.
    const { parent, x = 0, y = 0 } = input
    width = input.width
    placement = { parent_id: parent, x, y }
  }
  const props =
    width === undefined ? { markdown: input.markdown } : { markdown: input.markdown, w: width }
  return stageJSXPreview(source, node(SPEC_ELEMENT, props), placement, pageId, signal)
}
