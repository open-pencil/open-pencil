import { layerCode, type CodeFile } from '@open-pencil/core/io'
import { selectionToJSXWithLayers } from '@open-pencil/design-jsx'
import type { ComponentStyling } from '@open-pencil/dom-css/export'
import type { SceneGraph } from '@open-pencil/scene-graph'

import { starterSourceFor, type CodeSource } from '@/app/code/templates'

/** Generated code and the layer behind each of its elements, in pre-order. */
export interface GeneratedCode {
  code: string
  layerIds: ReadonlyArray<string | null>
}

/**
 * Sources generated as the panel opens them, which take a moment: components and HTML. A spec's
 * Markdown is read from the spec, not generated.
 */
export type AsyncCodeSource = Exclude<CodeSource, 'design-jsx' | 'markdown'>

/** Design JSX for the selection, or the starter for writing new layers. */
export function generatedDesignJSX(graph: SceneGraph, nodeIds: string[]): GeneratedCode {
  if (nodeIds.length === 0) return { code: starterSourceFor('design-jsx'), layerIds: [] }
  return selectionToJSXWithLayers(nodeIds, graph)
}

/** Each file of each component under a comment naming it, as a project would hold them. */
function componentFiles(files: readonly CodeFile[]): GeneratedCode {
  const code = files
    .map(({ path, content }) => {
      const text = typeof content === 'string' ? content : new TextDecoder().decode(content)
      if (path.endsWith('.vue')) return `<!-- ${path} -->\n${text}`
      return path.endsWith('.css') ? `/* ${path} */\n${text}` : `// ${path}\n${text}`
    })
    .join('\n')
  return { code, layerIds: files.flatMap((file) => file.layerIds ?? []) }
}

/**
 * Code generated for the selection that takes a moment to make: Vue and React components, as
 * the Storybook export generates them, and the same markup as HTML, its stylesheet in a `<style>`
 * and images left as the files they would be written to. Each is styled with a stylesheet or
 * with Tailwind.
 */
export async function generatedCodeAsync(
  source: AsyncCodeSource,
  styling: ComponentStyling,
  graph: SceneGraph,
  nodeIds: string[]
): Promise<GeneratedCode> {
  const framework = source === 'html-css' ? 'html' : source
  const files = await layerCode(graph, nodeIds, { framework, styling })
  if (framework !== 'html') return componentFiles(files)
  const page = files.at(0)
  if (!page || typeof page.content !== 'string') return { code: '', layerIds: [] }
  return { code: page.content, layerIds: page.layerIds ?? [] }
}
