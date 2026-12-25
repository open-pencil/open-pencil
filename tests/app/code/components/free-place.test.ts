import { expect, test } from 'bun:test'

import { freePlace } from '@/app/code/components/free-place'

const GAP = 40
const box = { x: 0, y: 0, width: 100, height: 100 }
const at = (x: number, y = 0, width = 100) => ({ x, y, width, height: 100 })

test('a free place is kept', () => {
  expect(freePlace(box, [], GAP)).toEqual({ x: 0, y: 0 })
  expect(freePlace(box, [at(140), at(0, 140)], GAP)).toEqual({ x: 0, y: 0 })
})

test('a taken place moves past what stands in it, whatever order that is in', () => {
  expect(freePlace(box, [at(190), at(50)], GAP)).toEqual({ x: 330, y: 0 })
})

test('room between two layers is taken when it is wide enough, and passed when it is not', () => {
  expect(freePlace(box, [at(0), at(280)], GAP)).toEqual({ x: 140, y: 0 })
  expect(freePlace(box, [at(0), at(279)], GAP)).toEqual({ x: 419, y: 0 })
})
