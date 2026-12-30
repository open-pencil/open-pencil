import { selectionToJSX } from '@open-pencil/design-jsx'
import type { SceneGraph } from '@open-pencil/scene-graph'

/**
 * The document as text a line diff reads, as Git's `textconv` shows a binary file: each page's
 * name, then its layers as design JSX.
 */
export function documentText(graph: SceneGraph): string {
  return graph
    .getPages()
    .map((page) => `# ${page.name}\n\n${selectionToJSX(page.childIds, graph)}\n`)
    .join('\n')
}
