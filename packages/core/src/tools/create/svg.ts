import * as v from 'valibot'

import type { SceneNode } from '@open-pencil/scene-graph'

import type { FigmaAPI } from '#core/figma-api'
import { graphOf } from '#core/figma-api/graph'
import { prepareSlotInsertion } from '#core/figma-api/slots'
import { createSVGNodesFromImport, prepareSVGImport, svgImportFonts } from '#core/io/formats/svg'
import { prepareSVGStyles } from '#core/io/formats/svg/styles/engine'
import { toolNumber, defineTool } from '#core/tools/schema'

/**
 * Imports SVG markup as layers under `parentId` (the current page by default), as `import_svg`
 * does, or `null` when it has nothing OpenPencil can draw. Loading the style engine and fonts
 * waits outside the caller's edit, so the layers come in one step.
 */
export async function importSVGLayers(
  figma: FigmaAPI,
  svg: string,
  options: {
    name?: string
    color?: string
    parentId?: string
    x?: number
    y?: number
    fit?: { width: number; height: number }
    transparentFrame?: boolean
  } = {}
): Promise<SceneNode | null> {
  // The engine loads outside the import's edit, so an edit made meanwhile stays out of its undo step.
  await graphOf(figma).waitOutsideEdit(prepareSVGStyles(svg))
  const data = prepareSVGImport(svg, { defaultColor: options.color, fit: options.fit })
  if (!data) return null
  // Text is measured and placed as it is created, so its fonts load first.
  await graphOf(figma).waitOutsideEdit(
    Promise.all(
      svgImportFonts(data).map(({ family, style }) => figma.loadFontAsync({ family, style }))
    )
  )
  const parentId = options.parentId ?? figma.currentPage.id
  // The parent may have been removed while the styles and fonts loaded.
  if (!graphOf(figma).getNode(parentId)) throw new Error(`Parent ${parentId} not found`)
  prepareSlotInsertion(graphOf(figma), parentId, 'import_svg')
  return createSVGNodesFromImport(graphOf(figma), parentId, data, {
    name: options.name,
    x: options.x,
    y: options.y,
    transparentFrame: options.transparentFrame
  })
}

export const importSVG = defineTool({
  name: 'import_svg',

  description:
    'Import SVG markup as editable layers, as pasting it into Figma does: a frame (a group without width, height, or viewBox) with a group per <g>, a vector per shape, a text per <text>, named by id, and mask groups for clipping. Supports shapes, <tspan> styles, inherited attributes, opacity, transforms, gradients, clip paths, and internal <use>.',
  execution: { kind: 'async', mutation: 'document' },
  input: v.strictObject({
    svg: v.pipe(
      v.string(),
      v.description('SVG markup string (e.g. \'<svg viewBox="0 0 24 24"><path d="M..."/></svg>\')')
    ),
    name: v.optional(
      v.pipe(
        v.string(),
        v.description(
          'Name for the created frame or group (default: the root <svg> id, else "Frame" or "Group")'
        )
      )
    ),
    color: v.optional(
      v.pipe(
        v.string(),
        v.description('Default color for currentColor fills/strokes (default: #000000)')
      )
    ),
    parent_id: v.optional(v.pipe(v.string(), v.description('Parent node ID'))),
    x: v.optional(toolNumber(v.pipe(v.number(), v.description('X position')))),
    y: v.optional(toolNumber(v.pipe(v.number(), v.description('Y position'))))
  }),
  execute: async (figma, args) => {
    if (!args.svg || typeof args.svg !== 'string') return { error: 'svg parameter is required' }
    const frame = await importSVGLayers(figma, args.svg, {
      name: args.name,
      color: args.color,
      parentId: args.parent_id,
      x: args.x,
      y: args.y
    })
    if (!frame) return { error: 'No supported SVG elements found in the markup' }
    return { id: frame.id, name: frame.name, type: frame.type }
  }
})
