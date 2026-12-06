import { fromUint8Array } from 'js-base64'
import * as v from 'valibot'

import { imageMimeType, imageSize } from '@open-pencil/scene-graph/images'

import type { FigmaAPI } from '#core/figma-api'
import { graphOf } from '#core/figma-api/graph'
import { defineTool, layoutLength, nodeIdInputSchema, positionInputs } from '#core/tools/schema'
import { stockPhotoTargetProblem } from '#core/tools/stock-photo/apply'

import {
  aspectRatioLine,
  createImageLayer,
  exportReference,
  IMAGE_ASPECT_RATIOS,
  layerSize,
  modelPreview,
  nearestAspectRatio,
  parentProblem,
  placeGeneratedImage,
  type PlacedLayer,
  targetPosition
} from './place'

export { IMAGE_ASPECT_RATIOS, type ImageAspectRatio } from './place'

/** The references the backend takes in one request. */
export const MAX_IMAGE_REFERENCES = 5
/** What the references may weigh together; the backend reads them as data URLs. */
export const MAX_REFERENCE_BYTES = 8 * 1024 * 1024
/** The longest prompt the model may write. */
export const MAX_IMAGE_PROMPT_LENGTH = 4_000

export interface ImageGenerationReference {
  data: Uint8Array
  mediaType: 'image/png'
}

export interface ImageGenerationRequest {
  /** Ends with the aspect line; the backend reads the picture's proportions from it. */
  prompt: string
  background: 'auto' | 'opaque' | 'transparent'
  /** Empty generates from the prompt alone; any edits with them. */
  references: ImageGenerationReference[]
}

/** The picture a provider made, as the service returned it. */
export interface GeneratedImage {
  data: Uint8Array
}

/** Where `generate_image_with_chatgpt` sends a request, such as the person's ChatGPT plan. */
export interface ImageGenerationProvider {
  generate(request: ImageGenerationRequest): Promise<GeneratedImage>
}

/** A generation the provider refused for a reason the model should pass on to the person. */
export class ImageGenerationRefusedError extends Error {
  override readonly name = 'ImageGenerationRefusedError'
}

let provider: ImageGenerationProvider | null = null

/** Sets where `generate_image_with_chatgpt` sends requests; `null` when there is nowhere to generate. */
export function setImageGenerationProvider(next: ImageGenerationProvider | null): void {
  provider = next
}

export interface ImageGenerationResult {
  id: string
  name: string
  /** The picture's own size in pixels. */
  width: number
  height: number
  mimeType: 'image/png'
  /** The placed layer as the model sees it, or the picture itself where the host cannot export. */
  base64: string
  /** The picture's size in bytes. */
  byteLength: number
  /** `fill` replaced a layer's fills; `new` added a rectangle. */
  placement: 'fill' | 'new'
}

const NOT_SET_UP =
  'Image generation is not set up. Ask the user to sign in to ChatGPT with a paid plan ' +
  'and to use a ChatGPT model as the Design model.'
const COULD_NOT_GENERATE = 'The image could not be generated.'

const imageGenerationInputSchema = v.strictObject({
  prompt: v.pipe(
    v.string(),
    v.minLength(1),
    v.maxLength(MAX_IMAGE_PROMPT_LENGTH),
    v.description(`What to draw, in natural language, up to ${MAX_IMAGE_PROMPT_LENGTH} characters`)
  ),
  id: v.optional(
    v.pipe(
      nodeIdInputSchema,
      v.description('The layer to fill: a frame, rectangle, or shape without children')
    )
  ),
  reference_ids: v.optional(
    v.pipe(
      v.array(
        v.pipe(nodeIdInputSchema, v.description('A layer whose look the picture should follow'))
      ),
      v.maxLength(MAX_IMAGE_REFERENCES),
      v.description(`Layers the picture should follow, at most ${MAX_IMAGE_REFERENCES}`)
    )
  ),
  background: v.pipe(
    v.optional(v.picklist(['auto', 'opaque', 'transparent'])),
    v.description('Whether the picture keeps a transparent background; auto lets the prompt decide')
  ),
  aspect_ratio: v.pipe(
    v.optional(v.picklist(IMAGE_ASPECT_RATIOS)),
    v.description('Proportions of a new layer; a filled layer keeps its own. 1:1 by default')
  ),
  width: v.optional(layoutLength('Width in pixels', 1)),
  height: v.optional(layoutLength('Height in pixels', 1)),
  parent_id: v.optional(
    v.pipe(
      v.string(),
      v.description('The frame or page to add a new layer to; the current page by default')
    )
  ),
  x: v.optional(positionInputs.x),
  y: v.optional(positionInputs.y),
  name: v.optional(v.pipe(v.string(), v.description('Name of the new layer')))
})
type ImageGenerationArgs = v.InferOutput<typeof imageGenerationInputSchema>

type Refusal = { error: string }

/** Why the call cannot start, or null; a refused call requests nothing. */
function startingProblem(figma: FigmaAPI, { id, parent_id: parentId }: ImageGenerationArgs) {
  if (id) {
    const target = figma.getNodeById(id)
    if (!target) return `Node "${id}" not found`
    const problem = stockPhotoTargetProblem(target, 'generated image')
    if (problem) return problem
  }
  return parentId ? parentProblem(figma, parentId) : null
}

/** The references as PNGs, within the byte limit, or the error that stops the call. */
async function exportReferences(
  figma: FigmaAPI,
  ids: string[]
): Promise<{ references: ImageGenerationReference[] } | Refusal> {
  let exported: Uint8Array[]
  try {
    exported = await graphOf(figma).waitOutsideEdit(
      Promise.all(ids.map((id) => exportReference(figma, id)))
    )
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
  const references = exported.map((data): ImageGenerationReference => ({
    data,
    mediaType: 'image/png'
  }))
  const bytes = references.reduce((sum, reference) => sum + reference.data.byteLength, 0)
  if (bytes > MAX_REFERENCE_BYTES) {
    return {
      error: `References take ${Math.round(bytes / 1024 / 1024)} MB together; pass at most ${MAX_REFERENCE_BYTES / 1024 / 1024} MB.`
    }
  }
  return { references }
}

/** The provider's picture, or the error the model gets; a failure keeps its details out of the chat. */
async function requestPicture(
  figma: FigmaAPI,
  request: ImageGenerationRequest
): Promise<{ picture: GeneratedImage; size: { width: number; height: number } } | Refusal> {
  if (!provider) return { error: NOT_SET_UP }
  try {
    const picture = await graphOf(figma).waitOutsideEdit(provider.generate(request))
    const size = imageSize(picture.data)
    if (size && imageMimeType(picture.data) === 'image/png') return { picture, size }
  } catch (error) {
    if (error instanceof ImageGenerationRefusedError) return { error: error.message }
    console.warn('Image generation failed', error)
    return { error: COULD_NOT_GENERATE }
  }
  console.warn('Image generation returned no PNG')
  return { error: COULD_NOT_GENERATE }
}

export const imageGeneration = defineTool({
  name: 'generate_image_with_chatgpt',

  description:
    'Generate an image with AI from a text prompt and place it: fill the layer named by id, ' +
    'or create a rectangle at parent_id/x/y. Up to 5 layers in reference_ids steer the result. ' +
    "It takes 12 to 60 seconds and uses the person's ChatGPT plan, so the Design model must be " +
    'a ChatGPT model on a paid plan; use it only when they ask for an image.',

  execution: { kind: 'async', mutation: 'document' },
  // The built-in chat alone: the MCP and WebMCP bridges cannot carry a call this long that
  // returns a picture.
  exposure: { mcp: false, webmcp: false },
  capabilities: ['document:write', 'network:access'],

  input: imageGenerationInputSchema,

  execute: async (figma, args) => {
    const problem = startingProblem(figma, args)
    if (problem) return { error: problem }
    const {
      prompt,
      id,
      reference_ids: referenceIds = [],
      background = 'auto',
      aspect_ratio: aspectRatio = '1:1',
      width,
      height,
      parent_id: parentId,
      x,
      y,
      name
    } = args

    // Read before the request, so the picture can land where the target was if it goes.
    const target = id ? figma.getNodeById(id) : null
    const position = target ? targetPosition(target) : null
    const ratio = position ? nearestAspectRatio(position.width, position.height) : aspectRatio

    const exported = await exportReferences(figma, referenceIds)
    if ('error' in exported) return exported
    const generated = await requestPicture(figma, {
      prompt: `${prompt}\n${aspectRatioLine(ratio)}`,
      background,
      references: exported.references
    })
    if ('error' in generated) return generated
    const { picture, size } = generated

    const sizeAsked = layerSize(size, ratio, width, height)
    const placed: PlacedLayer = position
      ? placeGeneratedImage(figma, picture.data, { id: target?.id ?? '', ...position })
      : createImageLayer(figma, picture.data, sizeAsked, { parentId, x, y, name })
    const preview = await modelPreview(figma, placed.id, position ?? sizeAsked)

    const result: ImageGenerationResult = {
      id: placed.id,
      name: placed.name,
      width: size.width,
      height: size.height,
      mimeType: 'image/png',
      base64: fromUint8Array(preview ?? picture.data),
      byteLength: picture.data.byteLength,
      placement: placed.placement
    }
    return result
  }
})
