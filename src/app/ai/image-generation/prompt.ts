import { designModelConnection } from '@/app/ai/models'

import { imageGenerationEnabled, imageGenerationState } from './availability'

export const IMAGE_GENERATION_OFF_NOTE =
  'Image generation is turned off. If the person asks for an image, say so, and tell them to ' +
  'turn on Image generation in the model’s Capabilities in Settings.'

/** The note while a paid sign-in could generate and the tool is off; null when nothing could. */
export function imageGenerationOffNote(): string | null {
  if (imageGenerationEnabled.value) return null
  return imageGenerationState(designModelConnection.value) === 'available'
    ? IMAGE_GENERATION_OFF_NOTE
    : null
}
