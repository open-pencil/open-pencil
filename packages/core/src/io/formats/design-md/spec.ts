import type { ElementNode } from 'comark/core'

import type { SceneGraph } from '@open-pencil/scene-graph'
import { joinSpecBlocks } from '@open-pencil/scene-graph/specs'

import { specComponents } from '#core/specs/components'
import { blockMarkdown, SPEC_INSTANCE_COMPONENT } from '#core/specs/parse'
import { uniqueReference, variableTokenName } from '#core/specs/tokens/inline'
import { SPEC_TOKEN_REFERENCE, SPEC_TOKEN_TAG } from '#core/specs/tokens/reference'

import { newDesignFrontmatter } from './live'
import type { DesignSection } from './sections'
import { designMarkdownTokens, type DesignMarkdownIssue, type DesignTokenSource } from './write'

/** What a DESIGN.md spec made from the document is named, so it saves as DESIGN.md. */
export const DESIGN_SPEC_NAME = 'DESIGN'

/** The sections DESIGN.md defines, in its order, and the token section each one lists. */
const SECTIONS: ReadonlyArray<{ heading: string; tokens?: DesignSection }> = [
  { heading: 'Overview' },
  { heading: 'Colors', tokens: 'colors' },
  { heading: 'Typography', tokens: 'typography' },
  { heading: 'Layout', tokens: 'spacing' },
  { heading: 'Shapes', tokens: 'rounded' },
  { heading: 'Motion', tokens: 'motion' },
  { heading: 'Components' },
  { heading: "Do's and Don'ts" }
]

/** A token a section lists: its path under the section, and the token that shows its value. */
interface ListedToken {
  label: string
  token: ElementNode | null
}

/** A list of tokens, each its name in bold and the token, which draws its value now. */
function tokenList(items: readonly ListedToken[]) {
  if (items.length === 0) return null
  const entries = items.map(({ label, token }): ElementNode => {
    const name: ElementNode = ['strong', {}, label]
    return token ? ['li', {}, name, ': ', token] : ['li', {}, name]
  })
  return ['ul', {}, ...entries] satisfies ElementNode
}

/**
 * The tokens a section lists by the path a DESIGN.md writes them at: each variable as a token, as
 * a DESIGN.md spec writes it, `{colors.primary}`, or by name where its name holds no section, and
 * each text style by its path alone, which no token shows.
 */
function sectionItems(
  graph: SceneGraph,
  sources: ReadonlyMap<string, DesignTokenSource>,
  section: DesignSection
): ListedToken[] {
  return [...sources].flatMap(([path, source]): ListedToken[] => {
    if (!path.startsWith(`${section}.`)) return []
    const label = path.slice(section.length + 1)
    if (source.kind === 'style') return [{ label, token: null }]
    const variable = graph.variables.get(source.id)
    if (!variable) return []
    const reference = uniqueReference(graph, variable)
    const attributes = reference
      ? { [SPEC_TOKEN_REFERENCE]: reference }
      : { name: variableTokenName(graph, variable) }
    const token: ElementNode = [SPEC_TOKEN_TAG, attributes]
    return [{ label, token }]
  })
}

/**
 * A DESIGN.md spec's Markdown for the document: front matter of its tokens, then DESIGN.md's
 * sections in its order, each listing what the document holds for it, its colors, lengths, and
 * motion as tokens that show their values as they change, and its components as instances.
 * Overview and Do's and Don'ts are left for the design system's own words. Its issues name what
 * the front matter leaves out, such as other modes, as a DESIGN.md export does.
 */
export async function designSystemMarkdown(
  graph: SceneGraph,
  name: string
): Promise<{ markdown: string; issues: DesignMarkdownIssue[] }> {
  const { sources, issues } = designMarkdownTokens(graph)
  const nodes: ElementNode[] = [['h1', {}, name]]
  for (const { heading, tokens } of SECTIONS) {
    nodes.push(['h2', {}, heading])
    const list = tokens ? tokenList(sectionItems(graph, sources, tokens)) : null
    if (list) nodes.push(list)
    if (heading === 'Components')
      for (const component of specComponents(graph))
        nodes.push([SPEC_INSTANCE_COMPONENT, { component: component.of }])
  }
  const blocks = await Promise.all(
    nodes.map(async (node) => ({ source: await blockMarkdown(node) }))
  )
  const markdown = joinSpecBlocks([{ source: newDesignFrontmatter(graph, name) }, ...blocks])
  return { markdown, issues }
}
