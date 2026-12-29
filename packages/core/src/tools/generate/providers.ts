/** An aspect ratio as width to height, such as `16:9`. */
export type AspectRatio = `${number}:${number}`

/**
 * The longest prompt a generation takes, in characters: what OpenPencil's services accept
 * (`MAX_PROMPT_LENGTH` in `@open-pencil/cloud/contract`).
 */
export const MAX_GENERATION_PROMPT_LENGTH = 4_000

/** The most reference layers `generate_image` takes in one call, whatever the generator. */
export const MAX_IMAGE_REFERENCES = 5

export interface ImageGenerationRequest {
  prompt: string
  aspectRatio: AspectRatio
  /** Layers the image should follow, as PNGs; left out when there are none. */
  references?: readonly Uint8Array[]
}

/**
 * Where `generate_image` sends prompts, such as OpenPencil Cloud or the person's ChatGPT plan,
 * and what it can draw. A generator that will not draw throws `GenerationRefusedError` with the
 * reason to pass on.
 */
export interface ImageGenerator {
  readonly aspectRatios: readonly AspectRatio[]
  /** The most references one request takes; none when left out. */
  readonly maxReferences?: number
  /** One image, as the bytes of its file. */
  generate(request: ImageGenerationRequest): Promise<Uint8Array>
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

/** What the model is told when a generation fails: a refusal's reason, or that it failed. */
export function generationFailure(error: unknown, what: string): { error: string } {
  if (error instanceof GenerationRefusedError) return { error: error.message }
  console.warn(`Could not generate ${what}`, error)
  return { error: `The ${what} could not be generated.` }
}

/**
 * What the model is told when nothing generates `what`. An agent with a generator of its own is
 * not offered the tool then (`unavailableGenerationTools`), but one that listed it first is told
 * to use its own.
 */
export function generationUnavailable(what: string): { error: string } {
  return {
    error:
      `Generating ${what} is not set up for the Design model's provider. ` +
      `If a tool of your own generates ${what}, use it and fill the layer with the file; ` +
      `otherwise offer stock photos, icons, or drawing it with shapes instead.`
  }
}
