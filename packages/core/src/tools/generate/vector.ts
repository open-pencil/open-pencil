import * as v from 'valibot'

import { getNodeEditCapability, ReadOnlyLibraryDefinitionError } from '#core/editor/capabilities'
import type { FigmaAPI } from '#core/figma-api'
import { graphOf } from '#core/figma-api/graph'
import { slotInsertionRefusal } from '#core/figma-api/slots'
import { importSVGLayers } from '#core/tools/create/svg'
import { defineTool, layoutLength, layoutPosition } from '#core/tools/schema'

import { closestAspectRatio } from './aspect'
import {
  currentVectorGenerator,
  generationFailure,
  generationUnavailable,
  MAX_GENERATION_PROMPT_LENGTH
} from './providers'

/** The size a drawing is given when the call names none. */
const DEFAULT_VECTOR_SIZE = 256
/** The longest name a drawing takes from its prompt. */
const MAX_NAME_LENGTH = 40

/** Why new layers cannot go under `parentId`, checked before a drawing is paid for. */
function parentRefusal(figma: FigmaAPI, parentId: string): string | null {
  const graph = graphOf(figma)
  const parent = graph.getNode(parentId)
  if (!parent) return `Parent ${parentId} not found`
  if (!graph.isContainer(parentId) && parent.type !== 'SLOT') {
    return `Parent ${parentId} (${parent.type}) cannot hold layers; use a frame, group, or page`
  }
  const capability = getNodeEditCapability(graph, parentId)
  if (!capability.editable) {
    return new ReadOnlyLibraryDefinitionError(capability.libraryId, capability.assetKey).message
  }
  return slotInsertionRefusal(graph, parentId, 'generate_vector')
}

function nameFrom(prompt: string): string {
  return prompt.length > MAX_NAME_LENGTH ? `${prompt.slice(0, MAX_NAME_LENGTH - 1)}…` : prompt
}

export const generateVector = defineTool({
  name: 'generate_vector',
  description:
    'Draw an illustration, icon, or logo from a prompt as editable vector layers, imported as ' +
    'import_svg does but on a frame without a fill, fitted within width by height in the ' +
    'aspect ratio closest to theirs. Each drawing costs money and takes up to half a minute, ' +
    'so prefer insert_icon for ordinary icons. Describe the subject, style, and colors in English.',
  execution: { kind: 'async', mutation: 'document' },
  // A page's WebMCP gets document tools only; a drawing spends the person's money.
  exposure: { webmcp: false },
  capabilities: ['document:write', 'network:access'],
  input: v.strictObject({
    prompt: v.pipe(
      v.string(),
      v.regex(/\S/, 'The prompt is empty'),
      v.maxLength(MAX_GENERATION_PROMPT_LENGTH),
      v.description(`What to draw, up to ${MAX_GENERATION_PROMPT_LENGTH} characters`)
    ),
    name: v.optional(
      v.pipe(v.string(), v.description('Name for the created frame (default: the prompt)'))
    ),
    parent_id: v.optional(
      v.pipe(v.string(), v.description('Parent node ID (default: the current page)'))
    ),
    x: v.optional(layoutPosition('X position')),
    y: v.optional(layoutPosition('Y position')),
    width: v.optional(
      layoutLength(
        `Width to fit the drawing in (default: the height, else ${DEFAULT_VECTOR_SIZE})`,
        1
      )
    ),
    height: v.optional(
      layoutLength(
        `Height to fit the drawing in (default: the width, else ${DEFAULT_VECTOR_SIZE})`,
        1
      )
    )
  }),
  execute: async (figma, args) => {
    const generator = currentVectorGenerator()
    if (!generator) return generationUnavailable('vectors')
    // Taken now, so a drawing asked for on one page lands there even if the person moves on.
    const parentId = args.parent_id ?? figma.currentPage.id
    const refusal = parentRefusal(figma, parentId)
    if (refusal) return { error: refusal }
    const width = args.width ?? args.height ?? DEFAULT_VECTOR_SIZE
    const height = args.height ?? args.width ?? DEFAULT_VECTOR_SIZE
    const aspectRatio = closestAspectRatio(width, height, generator.aspectRatios)
    if (!aspectRatio) return generationUnavailable('vectors')

    let svg: string
    try {
      svg = await graphOf(figma).waitOutsideEdit(
        generator.generate({ prompt: args.prompt.trim(), aspectRatio })
      )
    } catch (error) {
      return generationFailure(error, 'drawing')
    }
    // The parent may have been removed or changed while the drawing was made.
    const late = parentRefusal(figma, parentId)
    if (late) return { error: late }
    const created = await importSVGLayers(figma, svg, {
      name: args.name ?? nameFrom(args.prompt.trim()),
      parentId,
      x: args.x,
      y: args.y,
      fit: { width, height },
      // The drawing carries its own background when it wants one.
      transparentFrame: true
    })
    if (!created) return { error: 'The drawing had nothing OpenPencil can import.' }
    return {
      id: created.id,
      name: created.name,
      aspectRatio,
      width: created.width,
      height: created.height
    }
  }
})
