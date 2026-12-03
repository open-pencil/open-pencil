import type { ShaderRasterizer } from '@open-pencil/core'
import { imageMimeType } from '@open-pencil/scene-graph/images'
import { stillFrameEncoding } from '@open-pencil/scene-graph/paints'
import type { ShaderPreset } from '@open-pencil/scene-graph/shaders'

/** Whether this browser can draw shaders, which need WebGPU. */
export function canDrawShaders(): boolean {
  if (typeof navigator === 'undefined') return false
  // WebGPU is optional, though the DOM types declare it: shader paints keep their saved frame
  // without it.
  const gpu: unknown = Reflect.get(navigator, 'gpu')
  return gpu !== undefined
}

/** `preset` drawn over the image at `url`, stretched to the frame as the layer fills it. */
export function withShaderInput(preset: ShaderPreset, url: string): ShaderPreset {
  return {
    ...structuredClone(preset),
    components: [
      { type: 'ImageTexture', props: { url, objectFit: 'fill' } },
      ...structuredClone(preset.components)
    ]
  }
}

/** How often, and how far apart, a frame over an input is drawn again while the input loads. */
const INPUT_ATTEMPTS = 30
const INPUT_RETRY_MS = 16

/**
 * Whether nothing shows in `source`, read through a 2D copy, as WebGPU canvases have no pixels of
 * their own.
 */
function isBlank(source: HTMLCanvasElement | HTMLImageElement): boolean {
  const copy = document.createElement('canvas')
  copy.width = source.width
  copy.height = source.height
  const context = copy.getContext('2d')
  if (!context) return false
  context.drawImage(source, 0, 0)
  const { data } = context.getImageData(0, 0, copy.width, copy.height)
  for (let index = 3; index < data.length; index += 4) if (data[index] !== 0) return false
  return true
}

/**
 * Whether the input image at `url` shows anything. A frame over one that shows nothing may show
 * nothing itself, so it is not drawn again to wait for the input.
 */
async function inputShows(url: string): Promise<boolean> {
  const image = new Image()
  image.src = url
  try {
    await image.decode()
  } catch {
    return false
  }
  return !isBlank(image)
}

/** Draws `renderer`'s still again, a frame apart, until `canvas` shows something or time is up. */
async function redrawUntilShown(
  renderer: {
    renderFrame: (options: { deltaSeconds: number; waitForGpu: boolean }) => Promise<void>
  },
  canvas: HTMLCanvasElement,
  isDestroyed: () => boolean
): Promise<void> {
  for (let attempt = 0; attempt < INPUT_ATTEMPTS && isBlank(canvas); attempt++) {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, INPUT_RETRY_MS)
    })
    if (isDestroyed()) return
    await renderer.renderFrame({ deltaSeconds: 0, waitForGpu: false })
  }
}

/**
 * The drawn frame on `canvas`, encoded as its pixels call for. A WebGPU canvas has no pixels to
 * read, so the frame is copied to a 2D canvas first, and encoded from there.
 */
async function encodeFrame(canvas: HTMLCanvasElement): Promise<Blob | null> {
  const copy = document.createElement('canvas')
  copy.width = canvas.width
  copy.height = canvas.height
  const context = copy.getContext('2d')
  if (!context) return null
  context.drawImage(canvas, 0, 0)
  const { data } = context.getImageData(0, 0, copy.width, copy.height)
  const { type, quality } = stillFrameEncoding(data)
  return new Promise<Blob | null>((resolve) => {
    copy.toBlob(resolve, type, quality)
  })
}

/**
 * Draws shader frames with the `shaders` library's preset renderer on a detached WebGPU canvas,
 * one at a time, and encodes each as `stillFrameEncoding` picks from its pixels. The library is loaded on the first frame, so documents
 * without shaders never fetch it. Null where the browser has no WebGPU.
 */
export function createShaderRasterizer(): ShaderRasterizer | null {
  if (!canDrawShaders()) return null
  let destroyed = false
  // Read through a call: `destroy` may run while a frame is drawn.
  const isDestroyed = () => destroyed
  return {
    async render(preset, size, input) {
      const { createRendererFromJSON } = await import('shaders/core')
      if (isDestroyed()) return null
      const canvas = document.createElement('canvas')
      // The renderer sizes its buffer at the device pixel ratio itself.
      const ratio = window.devicePixelRatio || 1
      canvas.width = Math.max(1, Math.round(size.width / ratio))
      canvas.height = Math.max(1, Math.round(size.height / ratio))
      // A Shader effect's filters take in the layer, beneath them, as the library composes a
      // filter over what its earlier siblings draw.
      const inputURL = input
        ? URL.createObjectURL(new Blob([new Uint8Array(input)], { type: imageMimeType(input) }))
        : null
      const drawn = inputURL ? withShaderInput(preset, inputURL) : structuredClone(preset)
      const renderer = createRendererFromJSON(drawn)
      try {
        await renderer.initialize(canvas)
        // A still frame: the clocks stay at zero. The first frame only prepares the effects'
        // pipelines, so the one kept is the second; reading the canvas waits for the GPU.
        await renderer.renderFrame({ deltaSeconds: 0, waitForGpu: false })
        await renderer.renderFrame({ deltaSeconds: 0, waitForGpu: false })
        // The library loads an input image in the background and says nothing when it has, so a
        // frame over one is drawn again until it shows something, for a while at most.
        if (inputURL && (await inputShows(inputURL)))
          await redrawUntilShown(renderer, canvas, isDestroyed)
        if (isDestroyed()) return null
        // Without a usable GPU the renderer draws nothing and says so only here; keeping that
        // empty canvas would save a blank frame over the paint's own.
        if (renderer.getFailureReason() !== null) return null
        const blob = await encodeFrame(canvas)
        if (isDestroyed() || !blob) return null
        const bytes = new Uint8Array(await blob.arrayBuffer())
        return isDestroyed() ? null : bytes
      } finally {
        renderer.dispose()
        if (inputURL) URL.revokeObjectURL(inputURL)
      }
    },
    destroy() {
      destroyed = true
    }
  }
}
