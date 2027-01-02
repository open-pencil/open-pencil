import { describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { decodePNG } from '#core-tests/helpers/pixels'

import { getCanvasKit } from '@open-pencil/core/canvaskit'

const MATRIX_PATH = '/tmp/open-pencil-boolean-matrix.png'
const CELL_W = 180
const CELL_H = 150
const MATRIX_COLUMNS = 4
const MATRIX_ROWS = 8
const MIN_CELL_COLORED_PIXELS = 50

function isColoredPixel(pixels: Uint8Array, index: number): boolean {
  const isWhite = pixels[index] > 245 && pixels[index + 1] > 245 && pixels[index + 2] > 245
  return !isWhite && pixels[index + 3] > 0
}

function countCellColoredPixels(
  pixels: Uint8Array,
  imageWidth: number,
  column: number,
  row: number
): number {
  let count = 0
  const startX = column * CELL_W
  const startY = row * CELL_H
  for (let y = startY; y < startY + CELL_H; y++) {
    for (let x = startX; x < startX + CELL_W; x++) {
      if (isColoredPixel(pixels, (y * imageWidth + x) * 4)) count++
    }
  }
  return count
}

describe('boolean visual matrix', () => {
  test('generates a non-empty visual fixture for supported shape cases', async () => {
    const proc = Bun.spawnSync({
      cmd: [process.execPath, join(import.meta.dir, 'boolean-matrix.ts')],
      stdout: 'pipe',
      stderr: 'pipe'
    })
    expect(proc.exitCode).toBe(0)
    expect(existsSync(MATRIX_PATH)).toBe(true)

    const ck = await getCanvasKit()
    const bytes = await Bun.file(MATRIX_PATH).arrayBuffer()
    const { width, height, data: pixels } = decodePNG(ck, new Uint8Array(bytes))
    expect(width).toBe(720)
    expect(height).toBe(1200)

    let coloredPixels = 0
    for (let i = 0; i < pixels.length; i += 4) {
      if (isColoredPixel(pixels, i)) coloredPixels++
    }
    expect(coloredPixels).toBeGreaterThan(20_000)

    for (let row = 0; row < MATRIX_ROWS; row++) {
      for (let column = 0; column < MATRIX_COLUMNS; column++) {
        expect(countCellColoredPixels(pixels, width, column, row)).toBeGreaterThan(
          MIN_CELL_COLORED_PIXELS
        )
      }
    }
  })
})
