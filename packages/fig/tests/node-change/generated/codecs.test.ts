import { expect, test } from 'bun:test'

import { generatedFrameCodec } from '#fig/node-change/generated/codecs'
import { GENERATED_FRAMES_WRITTEN_AS_FRAMES } from '#fig/node-change/generated/frames'

import { GENERATED_FRAME_TYPES } from '@open-pencil/scene-graph/generated'

test('every generated frame type is read and written through a codec, or as a plain frame', () => {
  for (const type of GENERATED_FRAME_TYPES) {
    const asFrame = GENERATED_FRAMES_WRITTEN_AS_FRAMES.has(type)
    // A type is one or the other: a codec for a type written as a frame would go unused.
    expect({ type, codec: !!generatedFrameCodec(type) }).toEqual({ type, codec: !asFrame })
  }
})
