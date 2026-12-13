import { node, SPEC_ELEMENT } from '@open-pencil/design-jsx'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { besideContent } from '@open-pencil/scene-graph/coordinate'

import { findPageChildId, findPageId } from '#core/io/subgraph'
import { writeSpecMarkdown } from '#core/openpencil-api/specs'

import { namedComponents } from './components'
import { contextFits, previewContext, stageJSXPreview, type StagedJSXPreview } from './stage'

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
 * Stage the Markdown `set_spec` writes as that tool draws it: on a copy of the spec, which keeps
 * its fill, size and the layers of blocks that stay the same.
 */
async function stageSpecMarkdown(
  source: SceneGraph,
  input: SpecMarkdownPreview,
  pageId: string,
  signal?: AbortSignal
): Promise<StagedJSXPreview | null> {
  const spec = source.getNode(input.id)
  if (spec?.type !== 'SPEC' || findPageId(source, spec.id) !== pageId) return null
  const owner = findPageChildId(source, spec.id)
  if (!owner || !contextFits(source, owner)) return null
  const tree = node(SPEC_ELEMENT, { markdown: input.markdown })
  const graph = previewContext(source, pageId, owner, await namedComponents(source, tree))
  signal?.throwIfAborted()
  await writeSpecMarkdown(graph, spec.id, input.markdown)
  signal?.throwIfAborted()
  return { graph, pageId, nodeIds: [owner], renderedIds: [spec.id], replaceId: owner }
}

/**
 * Stage Markdown a spec tool is writing: a new spec as `<Spec>` where `create_spec` places one,
 * or the spec `set_spec` rewrites, redrawn. Null for a spec ID that names no spec.
 */
export async function stageSpecPreview(
  source: SceneGraph,
  input: NewSpecPreview | SpecMarkdownPreview,
  pageId: string,
  signal?: AbortSignal
): Promise<StagedJSXPreview | null> {
  signal?.throwIfAborted()
  if ('id' in input) return stageSpecMarkdown(source, input, pageId, signal)
  // Where create_spec places it: to the right of what the parent holds unless told where.
  const { parent, x, y, width, markdown } = input
  const beside = besideContent(source, parent ?? pageId)
  const props = width === undefined ? { markdown } : { markdown, w: width }
  return stageJSXPreview(
    source,
    node(SPEC_ELEMENT, props),
    { parent_id: parent, x: x ?? beside.x, y: y ?? beside.y },
    pageId,
    signal
  )
}
