import { getCanvasKit } from '@open-pencil/core/canvaskit'

export interface PixelImage {
  width: number
  height: number
  pixels: Uint8Array
}

/** Decodes an image file into straight sRGB pixels. */
export async function loadImage(path: string): Promise<PixelImage> {
  const ck = await getCanvasKit()
  const data = await Bun.file(path).arrayBuffer()
  const image = ck.MakeImageFromEncoded(new Uint8Array(data))
  if (!image) throw new Error(`Failed to decode ${path}`)
  const width = image.width()
  const height = image.height()
  const pixels = image.readPixels(0, 0, {
    alphaType: ck.AlphaType.Unpremul,
    colorType: ck.ColorType.RGBA_8888,
    colorSpace: ck.ColorSpace.SRGB,
    width,
    height
  })
  image.delete()
  if (!pixels) throw new Error(`Failed to read pixels from ${path}`)
  if (!(pixels instanceof Uint8Array)) throw new Error(`Expected 8-bit RGBA pixels in ${path}`)
  return { width, height, pixels }
}

/** One pixel's channels, 0 to 255; a point outside the image reads as transparent black. */
export function pixelAt(image: PixelImage, x: number, y: number) {
  const offset = (y * image.width + x) * 4
  const red = image.pixels[offset] ?? 0
  const green = image.pixels[offset + 1] ?? 0
  const blue = image.pixels[offset + 2] ?? 0
  const alpha = image.pixels[offset + 3] ?? 0
  return { red, green, blue, alpha }
}
