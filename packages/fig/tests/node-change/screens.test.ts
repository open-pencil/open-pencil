import { expect, test } from 'bun:test'

import { extractScreenProps } from '#fig/node-change/screens'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { DEFAULT_OVERLAY } from '@open-pencil/scene-graph/interactions'

test('values a newer schema added read as the defaults', () => {
  // A file is decoded by its own schema, which may name more than the types know.
  const record: NodeChange = JSON.parse(
    '{"overlayPositionType":"FUTURE","scrollDirection":"FUTURE","scrollBehavior":"FUTURE"}'
  )
  expect(extractScreenProps(record)).toMatchObject({
    scrollDirection: 'NONE',
    scrollBehavior: 'SCROLLS',
    overlay: { position: DEFAULT_OVERLAY.position }
  })
})
