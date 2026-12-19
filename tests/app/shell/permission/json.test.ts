import { describe, expect, test } from 'bun:test'

import { jsonLines } from '@/app/shell/permission/json'

describe('jsonLines', () => {
  test('colors keys, strings, literals, and punctuation line by line', () => {
    const lines = jsonLines(JSON.stringify({ a: 'x', n: 1, ok: true }, null, 2))
    expect(lines.map((line) => [line.indent, line.tokens.map((t) => t.text).join('')])).toEqual([
      [0, '{'],
      [2, '"a": "x",'],
      [2, '"n": 1,'],
      [2, '"ok": true'],
      [0, '}']
    ])
    expect(lines[1]?.tokens.filter((token) => token.tone !== 'plain')).toEqual([
      { text: '"a"', tone: 'key' },
      { text: ':', tone: 'punctuation' },
      { text: '"x"', tone: 'string' },
      { text: ',', tone: 'punctuation' }
    ])
    expect(lines[2]?.tokens.find((token) => token.text === '1')?.tone).toBe('literal')
  })
})
