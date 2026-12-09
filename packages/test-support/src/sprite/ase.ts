import {
  ASE_HEADER_FLAGS,
  ASE_LAYER_FLAGS,
  type AseCel,
  type AseFile,
  type AseFrame,
  type AseLayer,
  type AseRGBA
} from '@open-pencil/sprite'

/**
 * `.ase` files as the sprite codec models them, with the values Aseprite writes for a new sprite,
 * for tests that need a file without a fixture.
 */

/** An RGBA sprite of `width` by `height` with one 100 ms frame and nothing in it. */
export function aseFile(overrides: Partial<AseFile> = {}): AseFile {
  return {
    width: 4,
    height: 4,
    colorDepth: 32,
    flags: ASE_HEADER_FLAGS.layerOpacity | ASE_HEADER_FLAGS.groupBlending,
    speed: 100,
    transparentIndex: 0,
    pixelWidth: 1,
    pixelHeight: 1,
    grid: { x: 0, y: 0, width: 16, height: 16 },
    layers: [],
    frames: [aseFrame()],
    tags: [],
    palette: [],
    colorProfile: { type: 'srgb', flags: 0, gamma: 0, icc: null },
    externalFiles: [],
    slices: [],
    tilesets: [],
    userData: null,
    ...overrides
  }
}

export function aseFrame(cels: AseCel[] = [], duration = 100): AseFrame {
  return { duration, cels, unknownChunks: [] }
}

/** A visible, editable layer at the top level, normal and opaque. */
export function aseLayer(name: string, overrides: Partial<AseLayer> = {}): AseLayer {
  return {
    flags: ASE_LAYER_FLAGS.visible | ASE_LAYER_FLAGS.editable,
    type: 'image',
    childLevel: 0,
    defaultWidth: 0,
    defaultHeight: 0,
    blendMode: 'normal',
    opacity: 255,
    name,
    tilesetIndex: null,
    uuid: null,
    userData: null,
    ...overrides
  }
}

/** A cel whose image is `pixels`, already in the file's color depth. */
export function aseImageCel(
  layerIndex: number,
  width: number,
  height: number,
  pixels: Uint8Array,
  overrides: Partial<AseCel> = {}
): AseCel {
  return {
    layerIndex,
    x: 0,
    y: 0,
    opacity: 255,
    zIndex: 0,
    content: { type: 'image', image: { width, height, pixels } },
    extra: null,
    userData: null,
    ...overrides
  }
}

/** `count` RGBA pixels of one color. */
export function rgbaPixels(count: number, color: AseRGBA): Uint8Array {
  const pixels = new Uint8Array(count * 4)
  for (let pixel = 0; pixel < count; pixel++) {
    pixels.set([color.r, color.g, color.b, color.a], pixel * 4)
  }
  return pixels
}
