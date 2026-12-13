import * as v from 'valibot'

import { errorMessage } from '@open-pencil/std/errors'

import { graphOf } from '#core/figma-api/graph'
import { storeImage } from '#core/figma-api/images'
import { imageTarget } from '#core/tools/image-target'
import { defineTool, SLOW_TOOL_DEADLINE_MS } from '#core/tools/schema'

import { closestAspectRatio } from './aspect'
import {
  currentImageGenerator,
  generationFailure,
  generationUnavailable,
  MAX_GENERATION_PROMPT_LENGTH,
  MAX_IMAGE_REFERENCES
} from './providers'
import { exportReference } from './references'

export const generateImage = defineTool({
  name: 'generate_image',
  description:
    'Generate an image from a prompt and fill a leaf image placeholder or closed area geometry ' +
    "with it, cropped to cover. It is drawn in the aspect ratio closest to the layer's. Each " +
    'image costs money and takes several seconds, so generate only what stock photos cannot ' +
    'provide, such as an illustration or a specific scene. Describe the subject, style, ' +
    'composition, and colors in English. Layers in reference_ids steer the look where the ' +
    'provider takes references. Text, open lines, and containers with children are rejected.',
  execution: { kind: 'async', mutation: 'document', deadline: SLOW_TOOL_DEADLINE_MS },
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
    ),
    reference_ids: v.optional(
      v.pipe(
        v.array(v.string()),
        v.maxLength(MAX_IMAGE_REFERENCES),
        v.description(
          `Up to ${MAX_IMAGE_REFERENCES} layers whose look the image should follow, where the ` +
            'provider takes references'
        )
      )
    )
  }),
  execute: async (figma, { id, prompt, reference_ids: referenceIds = [] }) => {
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
    const maxReferences = generator.maxReferences ?? 0
    if (referenceIds.length > maxReferences) {
      return {
        error:
          maxReferences === 0
            ? "The Design model's image provider takes no references; describe the look instead."
            : `The Design model's image provider takes at most ${maxReferences} reference layers.`
      }
    }

    let references: Uint8Array[]
    try {
      references = await graphOf(figma).waitOutsideEdit(
        Promise.all(referenceIds.map((reference) => exportReference(figma, reference)))
      )
    } catch (error) {
      return { error: errorMessage(error) }
    }
    // Exporting the references took time, and the Design model may have moved to another
    // provider meanwhile: the call goes to the provider in place now, or not at all, as nothing is
    // charged to the one it started with.
    if (currentImageGenerator() !== generator) {
      return {
        error:
          "The Design model's image provider changed while the references were exported, so no " +
          'image was generated. Call again.'
      }
    }
    let bytes: Uint8Array
    try {
      bytes = await graphOf(figma).waitOutsideEdit(
        generator.generate({
          prompt: prompt.trim(),
          aspectRatio,
          ...(references.length > 0 && { references })
        })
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
