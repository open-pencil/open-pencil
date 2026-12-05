import * as v from 'valibot'

import { errorMessage } from '@open-pencil/std/errors'

import { graphOf } from '#core/figma-api/graph'
import { storeImage } from '#core/figma-api/images'
import { imageTarget } from '#core/tools/image-target'
import { defineTool } from '#core/tools/schema'

import { closestAspectRatio } from './aspect'
import {
  currentImageGenerator,
  generationFailure,
  generationUnavailable,
  MAX_GENERATION_PROMPT_LENGTH
} from './providers'

export const generateImage = defineTool({
  name: 'generate_image',
  description:
    'Generate an image from a prompt and fill a leaf image placeholder or closed area geometry ' +
    "with it, cropped to cover. It is drawn in the aspect ratio closest to the layer's. Each " +
    'image costs money and takes several seconds, so generate only what stock photos cannot ' +
    'provide, such as an illustration or a specific scene. Describe the subject, style, ' +
    'composition, and colors in English. Text, open lines, and containers with children are ' +
    'rejected.',
  execution: { kind: 'async', mutation: 'document' },
  // A page's WebMCP gets document tools only; a generation spends the person's money.
  exposure: { webmcp: false },
  capabilities: ['document:write', 'network:access'],
  input: v.strictObject({
    id: v.pipe(v.string(), v.description('The layer the image fills')),
    prompt: v.pipe(
      v.string(),
      v.regex(/\S/, 'The prompt is empty'),
      v.maxLength(MAX_GENERATION_PROMPT_LENGTH),
      v.description(`What to draw, up to ${MAX_GENERATION_PROMPT_LENGTH} characters`)
    )
  }),
  execute: async (figma, { id, prompt }) => {
    const generator = currentImageGenerator()
    if (!generator) return generationUnavailable('images')
    const target = imageTarget(figma, id)
    if ('failed' in target) return { error: target.failed.error }
    const aspectRatio = closestAspectRatio(
      target.node.width,
      target.node.height,
      generator.aspectRatios
    )
    if (!aspectRatio) return generationUnavailable('images')

    let bytes: Uint8Array
    try {
      bytes = await graphOf(figma).waitOutsideEdit(
        generator.generate({ prompt: prompt.trim(), aspectRatio })
      )
    } catch (error) {
      return generationFailure(error, 'image')
    }
    // Someone else may have removed or changed the layer while the image was drawn.
    const filled = imageTarget(figma, id)
    if ('failed' in filled) return { error: filled.failed.error }
    try {
      filled.node.fills = [
        { type: 'IMAGE', imageHash: storeImage(graphOf(figma), bytes), scaleMode: 'FILL' }
      ]
    } catch (error) {
      return { error: errorMessage(error) }
    }
    return { id, aspectRatio }
  }
})
