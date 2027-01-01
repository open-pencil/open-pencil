import { expect, test } from 'bun:test'

import { readFigCanvas } from '#fig/archive/index'
import { zipSync } from 'fflate'

const canvas = new TextEncoder().encode('fig-kiwi and the rest of a canvas')

test('a canvas is read without the images beside it', () => {
  const image = new Uint8Array(1000)
  for (const name of ['canvas.fig', 'canvas', 'Design.fig']) {
    const archive = zipSync({ [name]: canvas, 'preview.png': image, 'meta.json': image })
    expect(readFigCanvas(archive)).toEqual(canvas)
  }
  expect(readFigCanvas(canvas)).toBe(canvas)
})

test('a file without a canvas is refused', () => {
  expect(() => readFigCanvas(zipSync({ 'meta.json': canvas }))).toThrow('No canvas data')
  expect(() => readFigCanvas(new Uint8Array(100))).toThrow('Not a .fig file')
})
