import { fromUint8Array } from 'js-base64'
import * as v from 'valibot'

import { COMPONENT_STYLINGS } from '@open-pencil/dom-css/export'

import { graphOf } from '#core/figma-api/graph'
import { CODE_FRAMEWORKS, layerCode } from '#core/io/code'
import { defineTool, nodeNotFound } from '#core/tools/schema'

/** A file `export_code` returns: text as it is, binary as Base64. */
export interface ExportedCodeFile {
  path: string
  content: string
  encoding?: 'base64'
}

/** What `export_code` returns: the files, or an error naming a missing layer. */
export interface ExportCodeResult {
  files?: ExportedCodeFile[]
  error?: string
}

export const exportCode = defineTool({
  name: 'export_code',
  description:
    "Generate frontend code for layers, as the editor's Code panel does: each layer a Vue or React component, or all of them as HTML. " +
    'For Vue and React, the components their instances use come with them, each instance that component with its values as props (an instance changed beyond its properties draws its own layers), and a component set becomes one component with its variants as props. A layer with a behaviour is built on Reka UI (Vue) or Radix (React) with its states; ' +
    'motion, bound variables as design tokens, and vectors as inline SVG are included. ' +
    'Returns the files a project would hold; binary files are base64. Use it as the starting point for a component and adapt it to the project.',
  execution: { kind: 'async', mutation: 'none' },
  input: v.strictObject({
    ids: v.pipe(
      v.array(v.string()),
      v.minLength(1),
      v.description('Layer IDs to generate, each its own component')
    ),
    framework: v.pipe(
      v.picklist(CODE_FRAMEWORKS),
      v.description('vue: single-file components; react: TSX components; html: one page')
    ),
    styling: v.optional(
      v.pipe(
        v.picklist(COMPONENT_STYLINGS),
        v.description(
          'css: a stylesheet with a class per layer; tailwind: utility classes; tailwind-variants: utilities a tv() call chooses by the variant props (components only)'
        )
      ),
      'css'
    )
  }),
  execute: async (figma, { ids, framework, styling }): Promise<ExportCodeResult> => {
    // A layer on a page not loaded yet is found once its page loads.
    for (const id of ids) {
      if (!(await figma.getNodeByIdAsync(id))) return nodeNotFound(id)
    }
    const files = await layerCode(graphOf(figma), ids, { framework, styling })
    return {
      files: files.map(({ path, content }) =>
        typeof content === 'string'
          ? { path, content }
          : { path, content: fromUint8Array(content), encoding: 'base64' }
      )
    }
  }
})
