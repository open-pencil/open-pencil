/** An aspect ratio as width to height, such as `16:9`. */
export type AspectRatio = `${number}:${number}`

/**
 * The longest prompt a generation takes, in characters: what OpenPencil's services accept
 * (`MAX_PROMPT_LENGTH` in `@open-pencil/cloud/contract`).
 */
export const MAX_GENERATION_PROMPT_LENGTH = 4_000

/** Where `generate_image` sends prompts, and the aspect ratios it draws in. */
export interface ImageGenerator {
  readonly aspectRatios: readonly AspectRatio[]
  /** One image, as the bytes of its file. */
  generate(request: { prompt: string; aspectRatio: AspectRatio }): Promise<Uint8Array>
}

/** Where `generate_vector` sends prompts, and the aspect ratios it draws in. */
export interface VectorGenerator {
  readonly aspectRatios: readonly AspectRatio[]
  /** One drawing, as an SVG document. */
  generate(request: { prompt: string; aspectRatio: AspectRatio }): Promise<string>
}

/** A generation the provider refused for a reason the model should pass on to the person. */
export class GenerationRefusedError extends Error {
  override readonly name = 'GenerationRefusedError'
}

let imageGenerator: ImageGenerator | null = null
let vectorGenerator: VectorGenerator | null = null

/** Sets where `generate_image` sends prompts; `null` when there is nowhere to generate images. */
export function setImageGenerator(next: ImageGenerator | null): void {
  imageGenerator = next
}

/** Sets where `generate_vector` sends prompts; `null` when there is nowhere to draw vectors. */
export function setVectorGenerator(next: VectorGenerator | null): void {
  vectorGenerator = next
}

export function currentImageGenerator(): ImageGenerator | null {
  return imageGenerator
}

export function currentVectorGenerator(): VectorGenerator | null {
  return vectorGenerator
}

/** One reference picture the backend edits with: a layer, as a PNG. */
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

/**
 * Where `generate_image_with_chatgpt` sends a request, such as the person's ChatGPT plan. A
 * provider that will not answer throws `GenerationRefusedError` with the reason to pass on.
 */
export interface ImageGenerationProvider {
  /** The picture as the service returned it: a PNG. */
  generate(request: ImageGenerationRequest): Promise<Uint8Array>
}

let imageGenerationProvider: ImageGenerationProvider | null = null

/** Sets where `generate_image_with_chatgpt` sends requests; `null` when there is nowhere to generate. */
export function setImageGenerationProvider(next: ImageGenerationProvider | null): void {
  imageGenerationProvider = next
}

export function currentImageGenerationProvider(): ImageGenerationProvider | null {
  return imageGenerationProvider
}

/** What the model is told when a generation fails: a refusal's reason, or that it failed. */
export function generationFailure(error: unknown, what: string): { error: string } {
  if (error instanceof GenerationRefusedError) return { error: error.message }
  console.warn(`Could not generate ${what}`, error)
  return { error: `The ${what} could not be generated.` }
}

/** What the model is told when nothing generates `what`. */
export function generationUnavailable(what: string): { error: string } {
  return {
    error:
      `Generating ${what} is not set up. It needs an OpenPencil Cloud model whose plan ` +
      `includes it; offer stock photos, icons, or drawing it with shapes instead.`
  }
}
