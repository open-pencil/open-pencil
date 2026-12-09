import { describe, expect, test } from 'bun:test'

import { parsePhotoRequests } from '#core/tools/stock-photo/requests'

describe('parsePhotoRequests', () => {
  test('parses a single request and request arrays', () => {
    expect(parsePhotoRequests('{"id":"1:2","query":"forest"}')).toEqual([
      { id: '1:2', query: 'forest' }
    ])
    expect(parsePhotoRequests('[{"id":"1:2","query":"forest"}]')).toEqual([
      { id: '1:2', query: 'forest' }
    ])
  })

  test('rejects malformed JSON', () => {
    expect(parsePhotoRequests('[{"id":')).toEqual({ error: 'Invalid JSON in requests' })
  })

  test('rejects a request without a layer id or query, so every result names its layer', () => {
    expect(parsePhotoRequests('[{"id":"1:2","query":"forest"},{"query":"sea"}]')).toMatchObject({
      error: expect.stringContaining('Invalid requests')
    })
    expect(parsePhotoRequests('{"id":"1:2","query":"  "}')).toMatchObject({
      error: expect.stringContaining('Invalid requests')
    })
    expect(parsePhotoRequests('{"id":"1:2","query":"sea","orientation":"wide"}')).toMatchObject({
      error: expect.stringContaining('Invalid requests')
    })
  })

  test('removes prototype-polluting properties', () => {
    const result = parsePhotoRequests(
      '[{"id":"1:2","query":"forest","__proto__":{"polluted":true}}]'
    )

    expect(result).toEqual({ error: 'Invalid JSON in requests' })
    expect(Object.hasOwn(Object.prototype, 'polluted')).toBe(false)
  })
})
