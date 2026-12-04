import {
  COMPONENT_STYLINGS,
  layerComponents,
  layerMarkup,
  type ComponentStyling
} from '@open-pencil/dom-css/export'
import type { SceneGraph } from '@open-pencil/scene-graph'

import { vectorElement } from './formats/html/vectors'

/** What layers can be generated as: Vue or React components, or HTML. */
export const CODE_FRAMEWORKS = ['vue', 'react', 'html'] as const
export type CodeFramework = (typeof CODE_FRAMEWORKS)[number]

export { COMPONENT_STYLINGS as CODE_STYLINGS, type ComponentStyling as CodeStyling }

/** A generated file, and for markup the layer each of its elements draws, `null` for none. */
export interface CodeFile {
  path: string
  content: string | Uint8Array
  layerIds?: (string | null)[]
}

export interface LayerCodeOptions {
  framework: CodeFramework
  styling: ComponentStyling
}

/**
 * Layers as the Code panel generates them: each a Vue or React component, as the Storybook export
 * generates a component set's, or all of them as one HTML page with its stylesheet in a `<style>`
 * before the markup. Images the HTML points at follow it as files under `assets/`.
 */
export async function layerCode(
  graph: SceneGraph,
  layerIds: readonly string[],
  { framework, styling }: LayerCodeOptions
): Promise<CodeFile[]> {
  if (framework === 'html') {
    const {
      html,
      css,
      layerIds: drawn,
      images
    } = await layerMarkup(graph, layerIds, {
      vectorElement,
      styling
    })
    // The stylesheet's own element comes first and draws no layer.
    const page: CodeFile = css
      ? {
          path: 'index.html',
          content: `<style>\n${css}\n</style>\n\n${html}`,
          layerIds: [null, ...drawn]
        }
      : { path: 'index.html', content: html, layerIds: drawn }
    return [page, ...images]
  }
  const components = await layerComponents(graph, layerIds, framework, { vectorElement, styling })
  return components.flatMap((component) => component.files)
}
