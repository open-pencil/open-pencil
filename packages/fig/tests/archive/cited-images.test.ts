import { expect, test } from 'bun:test'

import { citedImages } from '#fig/archive/cited-images'
import { concatBytes, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js'

const image = (name: string) => ({ name: `images/${name}`, data: new Uint8Array([1]) })
const PAINTED = 'ab'.repeat(20)
const NAMED = 'cd'.repeat(20)
/** Starts as `PAINTED` does, so telling them apart takes the whole name. */
const UNUSED = `${'ab'.repeat(19)}00`

test('keeps images the data names as bytes or as text, in their order', () => {
  const data = concatBytes(
    new Uint8Array([7, 20]),
    hexToBytes(PAINTED),
    utf8ToBytes(`{"source":"${NAMED}"}`)
  )
  const images = [NAMED, UNUSED, PAINTED].map(image)
  expect(citedImages(images, data)).toEqual([images[0], images[2]])
})

test('drops an image whose name the data only starts', () => {
  const data = concatBytes(new Uint8Array([20]), hexToBytes(PAINTED).subarray(0, 19))
  expect(citedImages([image(PAINTED)], data)).toEqual([])
  expect(citedImages([image(PAINTED)], new Uint8Array())).toEqual([])
})

test('keeps an image whose name is not a hash', () => {
  const images = [image('cover')]
  expect(citedImages(images, new Uint8Array())).toEqual(images)
})
