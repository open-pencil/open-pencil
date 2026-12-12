import type { ImageFilter, Shader, Surface } from '@open-pencil/canvaskit'
import type { Color, Vector } from '@open-pencil/scene-graph/primitives'

import { noteSamplingDetail } from '#core/canvas/images/sampling'
import { cachedDataTile, cellValue } from '#core/canvas/noise/tile'
import { compiledProgram } from '#core/canvas/renderer/shaders'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import { defineShader, type Float4 } from '#core/canvas/sksl'

import gradientSource from './gradient.sksl?raw'
import noiseSource from './noise.sksl?raw'
import shadowSource from './shadow.sksl?raw'

interface NoiseUniforms {
  cellsPerUnit: number
  noiseCells: number
}

const DITHERED_SHADOW = defineShader<NoiseUniforms & { color: Float4 }>(
  'dithered shadow',
  noiseSource,
  shadowSource
)

const DITHERED_GRADIENT = defineShader<NoiseUniforms>(
  'dithered gradient',
  noiseSource,
  gradientSource
)

const NOISE_CELLS = 128

function buildTriangularNoiseTile(): Uint8Array {
  const pixels = new Uint8Array(NOISE_CELLS * NOISE_CELLS * 4)
  for (let y = 0; y < NOISE_CELLS; y++) {
    for (let x = 0; x < NOISE_CELLS; x++) {
      const at = (y * NOISE_CELLS + x) * 4
      pixels[at] = Math.round((cellValue(x, y, 0, 0) + cellValue(x, y, 0, 1)) * 127.5)
      pixels[at + 3] = 255
    }
  }
  return pixels
}

function makeNoiseShader(r: SkiaRenderer): Shader | null {
  const tile = cachedDataTile(r, 'dither', NOISE_CELLS, buildTriangularNoiseTile)
  const repeat = r.ck.TileMode.Repeat
  return (
    tile?.makeShaderOptions(repeat, repeat, r.ck.FilterMode.Nearest, r.ck.MipmapMode.None) ?? null
  )
}

// A CPU raster pays many times over for the runtime effect grain takes; a GPU does not notice it.
export function drawsGrainOn(surface: Pick<Surface, 'reportBackendTypeIsGPU'>): boolean {
  return surface.reportBackendTypeIsGPU()
}

export function drawingScreen<T>(r: SkiaRenderer, draw: () => T): T {
  if (!drawsGrainOn(r.surface)) {
    return draw()
  }
  const outer = r.dithering
  r.dithering = true
  try {
    return draw()
  } finally {
    r.dithering = outer
  }
}

export function dithers(r: Pick<SkiaRenderer, 'dithering' | 'images'>): boolean {
  return r.dithering && r.images.exporting === null
}

/**
 * Noise cells to a unit of the drawing: the output's pixels to a unit, rounded to a power of two
 * so a picture recorded with it replays at any detail within half an octave of its own.
 */
export function ditherCellsPerUnit(r: SkiaRenderer): number {
  const octave = Math.round(Math.log2(Math.max(r.images.detailScale, Number.MIN_VALUE)))
  noteSamplingDetail(r, { min: 2 ** (octave - 0.5), max: 2 ** (octave + 0.5) })
  return 2 ** octave
}

export function grainCellsPerUnit(r: SkiaRenderer): number | null {
  return dithers(r) ? ditherCellsPerUnit(r) : null
}

export function makeDitheredShadowFilter(
  r: SkiaRenderer,
  color: Color,
  cellsPerUnit: number,
  coverage: ImageFilter | null
): ImageFilter | null {
  const noise = makeNoiseShader(r)
  if (!noise) {
    return null
  }
  const program = compiledProgram(r.ck, r.shaders, DITHERED_SHADOW)
  try {
    return r.ck.ImageFilter.MakeRuntimeShaderWithInputs(
      program.effect,
      program.uniforms({
        cellsPerUnit,
        noiseCells: NOISE_CELLS,
        color: [color.r, color.g, color.b, color.a]
      }),
      { coverage },
      0,
      { noise }
    )
  } finally {
    noise.delete()
  }
}

function makePlainDropShadow(
  r: SkiaRenderer,
  offset: Vector,
  sigma: number,
  color: Color,
  input: ImageFilter | null
): ImageFilter | null {
  return r.ck.ImageFilter.MakeDropShadowOnly(
    offset.x,
    offset.y,
    sigma,
    sigma,
    r.ck.Color4f(color.r, color.g, color.b, color.a),
    input
  )
}

export function makeDropShadow(
  r: SkiaRenderer,
  offset: Vector,
  sigma: number,
  color: Color,
  input: ImageFilter | null
): ImageFilter | null {
  if (!dithers(r)) {
    return makePlainDropShadow(r, offset, sigma, color, input)
  }
  const blurred = r.ck.ImageFilter.MakeBlur(sigma, sigma, r.ck.TileMode.Decal, input)
  const moved = r.ck.ImageFilter.MakeOffset(offset.x, offset.y, blurred)
  try {
    return (
      makeDitheredShadowFilter(r, color, ditherCellsPerUnit(r), moved) ??
      makePlainDropShadow(r, offset, sigma, color, input)
    )
  } finally {
    moved.delete()
    blurred.delete()
  }
}

export function makeDitheredGradient(r: SkiaRenderer, gradient: Shader): Shader {
  if (!dithers(r)) {
    return gradient
  }
  const noise = makeNoiseShader(r)
  if (!noise) {
    return gradient
  }
  const program = compiledProgram(r.ck, r.shaders, DITHERED_GRADIENT)
  try {
    return program.effect.makeShaderWithChildren(
      program.uniforms({
        cellsPerUnit: ditherCellsPerUnit(r),
        noiseCells: NOISE_CELLS
      }),
      [noise, gradient]
    )
  } finally {
    noise.delete()
  }
}
