import { layerComponents, layerMarkup, type ComponentStyling } from '@open-pencil/dom-css/export'
import { html } from '@open-pencil/emit'
import type { SceneGraph } from '@open-pencil/scene-graph'

import { maskImage, vectorElement } from './formats/html/vectors'
import { lottieFileSource } from './formats/lottie/files'

/** What layers can be generated as: Vue or React components, or HTML. */
export const CODE_FRAMEWORKS = ['vue', 'react', 'html'] as const
export type CodeFramework = (typeof CODE_FRAMEWORKS)[number]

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
 * before the markup and its scripts after. Images and animations the HTML points at follow it
 * as files under `assets/`. A layer marked as a Lottie animation plays it with the dotLottie
 * player in place of its layers.
 */
export async function layerCode(
  graph: SceneGraph,
  layerIds: readonly string[],
  { framework, styling }: LayerCodeOptions
): Promise<CodeFile[]> {
  const lottieFile = await lottieFileSource(graph, layerIds)
  if (framework === 'html') {
    const {
      html: markup,
      css,
      layerIds: drawn,
      images,
      scripts
    } = await layerMarkup(graph, layerIds, { vectorElement, maskImage, lottieFile, styling })
    // The stylesheet's own element comes first and the scripts last, and they draw no layer.
    const parts = [
      ...(css ? [html.styleElement(`\n${css}\n`)] : []),
      markup,
      ...scripts.map((script) => `<script>${script}</script>`)
    ]
    const page: CodeFile = {
      path: 'index.html',
      content: parts.join('\n\n'),
      layerIds: [...(css ? [null] : []), ...drawn, ...scripts.map(() => null)]
    }
    return [page, ...images]
  }
  const components = await layerComponents(graph, layerIds, framework, {
    vectorElement,
    maskImage,
    lottieFile,
    styling
  })
  return components.flatMap((component) => component.files)
}
