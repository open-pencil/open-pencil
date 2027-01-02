import { describe, expect, test } from 'bun:test'

import {
  createNodeChangesMessage,
  decodeMessage,
  encodeMessage,
  getSchemaBytes,
  initCodec,
  type NodeChange
} from '../src/fig/codec'
import type { Color } from '../src/fig/types'

const red: Color = { r: 1, g: 0, b: 0, a: 1 }

describe('Figma Kiwi codec', () => {
  test('initializes schema and exposes schema bytes', async () => {
    await initCodec()

    expect(getSchemaBytes().length).toBeGreaterThan(0)
  })

  test('encodes and decodes empty node change messages', async () => {
    await initCodec()

    const encoded = encodeMessage(createNodeChangesMessage(1, 0, []))
    const decoded = decodeMessage(encoded)

    expect(decoded.type).toBe('NODE_CHANGES')
  })

  test('encodes variable-bound paint messages', async () => {
    await initCodec()

    const nodeChange: NodeChange = {
      guid: { sessionID: 1, localID: 2 },
      type: 'RECTANGLE',
      fillPaints: [
        {
          type: 'SOLID',
          color: red,
          colorVar: {
            dataType: 'ALIAS',
            resolvedDataType: 'COLOR',
            value: { alias: { guid: { sessionID: 7, localID: 9 } } }
          }
        }
      ]
    }
    const encoded = encodeMessage(createNodeChangesMessage(1, 0, [nodeChange]))

    expect(encoded.length).toBeGreaterThan(0)
  })
})
