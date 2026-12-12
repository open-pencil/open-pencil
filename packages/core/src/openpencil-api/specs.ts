import { isEqual } from 'es-toolkit'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { besideContent } from '@open-pencil/scene-graph/coordinate'
import { slotScope } from '@open-pencil/scene-graph/slots'
import { isDesignSystemSpec, withDesignSystem } from '@open-pencil/scene-graph/specs'

import {
  designFrontmatterImport,
  designSpecMarkdown,
  specDesignFrontmatter
} from '#core/io/formats/design-md/live'
import { DESIGN_SPEC_NAME, designSystemMarkdown } from '#core/io/formats/design-md/spec'
import { importTokensIntoGraph } from '#core/io/formats/design-tokens/apply'
import { layoutAuthoredNodes } from '#core/layout'
import {
  assertSpecMarkdownLength,
  createSpecNode,
  drawSpecBlocks,
  parseSpecBlocks,
  readSpecMarkdown,
  redrawSpecTokens,
  renderSpecMarkdown,
  replaceInMarkdown,
  specBlockState
} from '#core/specs'
import { prepareGraphFonts } from '#core/text/prepare'

import { nodeOf, type NodeRef } from './behaviours'

/**
 * Where a new spec goes: its parent, top-left corner, and width, and whether it is a DESIGN.md.
 * Without a corner it goes to the right of what the parent holds, so it never covers the designs
 * it describes.
 */
export interface NewSpec {
  parent?: NodeRef
  x?: number
  y?: number
  width?: number
  /** A DESIGN.md: its front matter and the document's variables and text styles kept in step. */
  designSystem?: boolean
}

function specOf(graph: SceneGraph, ref: NodeRef): SceneNode {
  const node = nodeOf(graph, ref)
  if (node.type !== 'SPEC') throw new Error(`${node.name} is a ${node.type}, not a spec`)
  return node
}

/** Lays a spec out once the fonts its blocks use are loaded. */
async function layOut(graph: SceneGraph, spec: SceneNode): Promise<void> {
  await prepareGraphFonts(graph, [spec.id])
  layoutAuthoredNodes(graph, [spec.id])
}

/**
 * Imports the tokens a spec's DESIGN.md front matter holds into the document's variables and text
 * styles, where they differ, as the editor does when the front matter is edited: where `baseline`,
 * the front matter before the edit, is given, only those the edit changed.
 */
async function importDesignFrontmatter(
  graph: SceneGraph,
  spec: SceneNode,
  baseline?: string
): Promise<void> {
  const front = specDesignFrontmatter(graph, spec)
  const pageId = graph.pageOf(spec.id)
  // A spec on no page has no collection to import into, and a rewrite would drop the tokens the
  // document lacks, so its front matter stays as written.
  if (!front || !pageId) return
  const plan = await designFrontmatterImport(graph, front.source, baseline)
  if (plan) importTokensIntoGraph(graph, pageId, plan)
  // The front matter follows the document's tokens, imported or not, as the editor's does, and
  // references drawn before their variables existed draw their values now.
  await redrawSpecTokens(graph, [spec])
}

/**
 * Markdown as `spec` keeps it: for a DESIGN.md, its tokens moved into its front matter, as the
 * editor does when it is turned into one, so `yaml` blocks in the body are synced too.
 */
async function specSource(graph: SceneGraph, spec: SceneNode, markdown: string): Promise<string> {
  return isDesignSystemSpec(spec) ? designSpecMarkdown(graph, markdown, spec.name) : markdown
}

/** Draws a spec's Markdown and lays it out, its DESIGN.md front matter's tokens imported. */
async function draw(graph: SceneGraph, spec: SceneNode, markdown: string): Promise<void> {
  const baseline = specDesignFrontmatter(graph, spec)?.source
  await renderSpecMarkdown(graph, spec.id, await specSource(graph, spec, markdown))
  await importDesignFrontmatter(graph, spec, baseline)
  await layOut(graph, spec)
}

/**
 * A DESIGN.md spec's Markdown: its tokens moved into its front matter, or, for no Markdown, one
 * made from the document, which names the spec DESIGN so it saves as DESIGN.md.
 */
async function designMarkdownFor(graph: SceneGraph, markdown: string): Promise<string> {
  return markdown.trim()
    ? designSpecMarkdown(graph, markdown, DESIGN_SPEC_NAME)
    : (await designSystemMarkdown(graph, DESIGN_SPEC_NAME)).markdown
}

export async function createSpec(
  graph: SceneGraph,
  pageId: string,
  markdown: string,
  options: NewSpec = {}
): Promise<SceneNode> {
  const parent = options.parent ? nodeOf(graph, options.parent) : graph.getNode(pageId)
  if (!parent) throw new Error(`No page ${pageId}`)
  // An instance's or a generated frame's layers come from its template; nothing is added to them.
  const scope = slotScope(graph, parent.id)
  if (scope.kind === 'locked')
    throw new Error(
      `${parent.name} takes no layers of its own; place the spec beside ${scope.owner.name}`
    )
  // Written and refused before the spec exists, so a script that catches it is left no empty spec.
  const source = options.designSystem ? await designMarkdownFor(graph, markdown) : markdown
  assertSpecMarkdownLength(source)
  const beside = besideContent(graph, parent.id)
  const spec = createSpecNode(graph, parent.id, {
    x: options.x ?? beside.x,
    y: options.y ?? beside.y,
    ...(options.width ? { width: options.width } : {})
  })
  if (options.designSystem) {
    const name = markdown.trim() ? spec.name : DESIGN_SPEC_NAME
    graph.updateNode(spec.id, { name, pluginData: withDesignSystem(spec, true) })
  }
  await draw(graph, spec, source)
  return spec
}

export function getSpecMarkdown(graph: SceneGraph, ref: NodeRef): Promise<string> {
  return readSpecMarkdown(graph, specOf(graph, ref))
}

export async function writeSpecMarkdown(
  graph: SceneGraph,
  ref: NodeRef,
  markdown: string
): Promise<void> {
  await draw(graph, specOf(graph, ref), markdown)
}

export async function replaceSpecMarkdown(
  graph: SceneGraph,
  ref: NodeRef,
  oldText: string,
  newText: string
): Promise<string> {
  const spec = specOf(graph, ref)
  const typed = blocksState(graph, spec)
  const replaced = replaceInMarkdown(await readSpecMarkdown(graph, spec), oldText, newText)
  const markdown = await specSource(graph, spec, replaced)
  assertSpecMarkdownLength(markdown)
  const blocks = await parseSpecBlocks(markdown)
  // Someone typed into the spec while Comark read and parsed it: drawing the replacement would
  // undo what they typed.
  if (!isEqual(blocksState(graph, spec), typed))
    throw new Error('The spec changed while it was edited; read it again with get_spec')
  const baseline = specDesignFrontmatter(graph, spec)?.source
  await drawSpecBlocks(graph, spec.id, blocks)
  await importDesignFrontmatter(graph, spec, baseline)
  await layOut(graph, spec)
  // A DESIGN.md's front matter is rewritten as its tokens are synced, so the Markdown returned is
  // the spec's own now, which a following edit can quote.
  return readSpecMarkdown(graph, spec)
}

/** What each block of a spec shows, to tell whether any changed. */
function blocksState(graph: SceneGraph, spec: SceneNode) {
  return graph.getChildren(spec.id).map((layer) => specBlockState(graph, layer))
}
