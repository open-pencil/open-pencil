import { generateImage } from './image'
import { currentImageGenerator, currentVectorGenerator } from './providers'
import { generateVector } from './vector'

/**
 * The generation tools with nowhere to send prompts now, as when the Design model's provider
 * generates nothing. Agents are not offered them, so one with an image generator of its own uses
 * that rather than a tool that would only refuse.
 */
export function unavailableGenerationTools(): string[] {
  const tools: string[] = []
  if (!currentImageGenerator()) tools.push(generateImage.name)
  if (!currentVectorGenerator()) tools.push(generateVector.name)
  return tools
}
