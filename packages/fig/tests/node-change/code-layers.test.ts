import { expect, test } from 'bun:test'

import { nodeChangeToProps } from '#fig/node-change/index'
import { hexToBytes } from '@noble/hashes/utils.js'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'

const SNAPSHOT = 'ab'.repeat(20)

/** A Figma code layer as its file records it: no paints of its own, and a picture of its render. */
const CODE_LAYER: NodeChange = {
  type: 'CODE_INSTANCE',
  name: 'Code 1',
  size: { x: 600, y: 400 },
  codeSnapshot: {
    state: 'OK',
    paints: [{ type: 'IMAGE', image: { hash: hexToBytes(SNAPSHOT) }, imageScaleMode: 'STRETCH' }],
    layoutSize: { x: 600, y: 400 },
    devicePixelRatio: 2
  }
}

test('a Figma code layer is read as a rectangle filled with the picture of its render', () => {
  const props = nodeChangeToProps(CODE_LAYER, [])
  expect(props).toMatchObject({ nodeType: 'RECTANGLE', name: 'Code 1', width: 600, height: 400 })
  expect(props.fills).toMatchObject([{ type: 'IMAGE', imageHash: SNAPSHOT }])
})

test('a code layer never rendered has no fill', () => {
  expect(nodeChangeToProps({ ...CODE_LAYER, codeSnapshot: undefined }, []).fills).toEqual([])
})
