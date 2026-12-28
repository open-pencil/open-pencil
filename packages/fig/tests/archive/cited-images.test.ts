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
    new Uint8Array([7, 0xab]),
    hexToBytes(PAINTED),
    utf8ToBytes(`{"source":"${NAMED}"}`)
  )
  const images = [NAMED, UNUSED, PAINTED].map(image)
  expect(citedImages(images, data)).toEqual([images[0], images[2]])
})

test('drops an image whose name the data only starts', () => {
  const data = hexToBytes(PAINTED).subarray(0, 19)
  expect(citedImages([image(PAINTED)], data)).toEqual([])
  expect(citedImages([image(PAINTED)], new Uint8Array())).toEqual([])
})

test('keeps an image whose name is not a hash', () => {
  const images = [image('cover')]
  expect(citedImages(images, new Uint8Array())).toEqual(images)
})

test('keeps every image when the data may spell a name with JSON escapes', () => {
  const images = [PAINTED, NAMED].map(image)
  const named = (first: string) => utf8ToBytes(`{"source":"${first}${NAMED.slice(1)}"}`)
  expect(citedImages(images, named('\\u0063'))).toEqual(images)
  // An escape of a character no name holds, as JSON writes a control character, keeps nothing.
  expect(citedImages(images, utf8ToBytes('{"text":"\\u001f\\n"}'))).toEqual([])
})
