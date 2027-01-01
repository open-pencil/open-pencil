import { describe, expect, test } from 'bun:test'

import {
  parseCSSColor,
  parseCSSDeclarations,
  parseCSSNumber,
  parseCSSURLReferences,
  parseFragmentReference,
  replaceCSSURLs,
  trimCSSWhitespace
} from '@open-pencil/scene-graph/css'

describe('parseCSSNumber', () => {
  test.each([
    ['12', 12],
    ['12px', 12],
    [' -4.5PX ', -4.5],
    ['0.75rem', 12],
    ['.5', 0.5]
  ])('reads %p as %p pixels', (value, pixels) => {
    expect(parseCSSNumber(value)).toBe(pixels)
  })

  test.each([undefined, '', 'auto', '50%', '1.5em', '10vh', 'calc(1px + 2px)', 'abc'])(
    'reads no pixels from %p',
    (value) => {
      expect(parseCSSNumber(value)).toBeNull()
    }
  )
})

describe('parseCSSDeclarations', () => {
  test('splits declarations at the semicolons between them', () => {
    expect(parseCSSDeclarations(' color:red;; margin : 0 auto ;--gap:; not-one ')).toEqual([
      ['color', 'red'],
      ['margin', '0 auto']
    ])
  })

  test('keeps the semicolons and colons a url, a string, or a function holds', () => {
    const image = 'url(data:image/png;base64,iVBORw0KGgo=)'
    const quoted = 'url("data:image/svg+xml;utf8,<svg fill=\'red\'/>"), "a;b"'
    expect(parseCSSDeclarations(`mask: ${image};background: ${quoted};top:0`)).toEqual([
      ['mask', image],
      ['background', quoted],
      ['top', '0']
    ])
  })

  test('reads an apostrophe after a letter of two code units or a combining mark as a letter', () => {
    expect(parseCSSDeclarations("font-family:\u{10400}'x;font-size:20px")).toEqual([
      ['font-family', "\u{10400}'x"],
      ['font-size', '20px']
    ])
    expect(parseCSSDeclarations("font-family:Cafe\u0301's;font-size:20px")).toEqual([
      ['font-family', "Cafe\u0301's"],
      ['font-size', '20px']
    ])
  })

  test('opens no comment or string inside an unquoted url or after a backslash', () => {
    expect(
      parseCSSDeclarations("background:url(https://x.test/a/*);font-family:O'Reilly;font-size:20px")
    ).toEqual([
      ['background', 'url(https://x.test/a/*)'],
      ['font-family', "O'Reilly"],
      ['font-size', '20px']
    ])
    expect(parseCSSDeclarations("--x:\\';font-family:'Arial';font-size:20px")).toEqual([
      ['--x', "\\'"],
      ['font-family', "'Arial'"],
      ['font-size', '20px']
    ])
  })

  test('reads an apostrophe inside an unquoted name as a letter', () => {
    expect(parseCSSDeclarations("font-family:O'Reilly;font-size:20px")).toEqual([
      ['font-family', "O'Reilly"],
      ['font-size', '20px']
    ])
    expect(parseCSSDeclarations("font-family:O'Reilly, 'Arial';top:0")).toEqual([
      ['font-family', "O'Reilly, 'Arial'"],
      ['top', '0']
    ])
    expect(
      parseCSSDeclarations("font-family:O'Reilly;font-size:20px;font-family:O'Reilly")
    ).toEqual([
      ['font-family', "O'Reilly"],
      ['font-size', '20px'],
      ['font-family', "O'Reilly"]
    ])
    expect(parseCSSDeclarations('--x:a"/*";font-size:20px')).toEqual([
      ['--x', 'a"/*"'],
      ['font-size', '20px']
    ])
    expect(parseCSSDeclarations("--x:/* it's */a;--y:'b\\';c'")).toEqual([
      ['--x', 'a'],
      ['--y', "'b\\';c'"]
    ])
    expect(parseCSSDeclarations("content:'a;b';font-family:'Arial'")).toEqual([
      ['content', "'a;b'"],
      ['font-family', "'Arial'"]
    ])
  })

  test('keeps the spaces CSS does not skip', () => {
    expect(parseCSSDeclarations('--x: \u00A0 ;--y:\\ ')).toEqual([
      ['--x', '\u00A0'],
      ['--y', '\\ ']
    ])
  })

  test('copies a function as written, however deep it nests', () => {
    const nested = 'x('.repeat(20_000) + ')'.repeat(20_000)
    expect(parseCSSDeclarations(`--deep:${nested};top:0`)).toEqual([
      ['--deep', nested],
      ['top', '0']
    ])
    // An unclosed function or string holds the rest, without a closing mark of its own.
    expect(parseCSSDeclarations('width:calc( 1px + 2px;top:0')).toEqual([
      ['width', 'calc( 1px + 2px;top:0']
    ])
    expect(parseCSSDeclarations('content: "a;b')).toEqual([['content', '"a;b']])
  })

  test('ignores comments', () => {
    expect(parseCSSDeclarations('/* top: 1px; */ top: /* two */ 2px')).toEqual([['top', '2px']])
    expect(parseCSSDeclarations('width:1/**/2px')).toEqual([['width', '1 2px']])
  })
})

describe('parseCSSColor', () => {
  test('reads a color', () => {
    expect(parseCSSColor(' #ff0000 ')).toEqual({ r: 1, g: 0, b: 0, a: 1 })
  })

  test.each([undefined, '', 'nope', 'transparent', 'rgba(0, 0, 0, 0)', 'rgb(0 0 0 / 0)', '#0000'])(
    'reads no color from %p, which paints nothing',
    (value) => {
      expect(parseCSSColor(value)).toBeNull()
    }
  )
})

describe('parseFragmentReference', () => {
  test('reads the id a reference points to in its own document, decoded', () => {
    expect(parseFragmentReference('#mark')).toBe('mark')
    expect(parseFragmentReference(' #a%20b ')).toBe('a b')
  })

  test('refuses a reference to another file or without an id', () => {
    expect(parseFragmentReference('sprite.svg#icon')).toBeNull()
    expect(parseFragmentReference('https://example.test/a.svg#icon')).toBeNull()
    expect(parseFragmentReference('?v=2#icon')).toBeNull()
    expect(parseFragmentReference('#')).toBeNull()
    expect(parseFragmentReference(undefined)).toBeNull()
  })
})

describe('parseCSSURLReferences', () => {
  test("lists a value's local url() ids, quoted or not, and leaves out other files", () => {
    expect(parseCSSURLReferences('url(#clip) url("#mask%201") url(other.svg#x)')).toEqual([
      'clip',
      'mask 1'
    ])
  })
})

describe('trimCSSWhitespace', () => {
  test('drops only the whitespace CSS skips, at either end', () => {
    expect(trimCSSWhitespace(' \t\n\f\r12px \r\n')).toBe('12px')
    expect(trimCSSWhitespace(' 12px ')).toBe(' 12px ')
    expect(trimCSSWhitespace(' \n ')).toBe('')
  })

  test('keeps a space a backslash escapes, but not one after an escaped backslash', () => {
    expect(trimCSSWhitespace('a\\  ')).toBe('a\\ ')
    expect(trimCSSWhitespace('a\\\\ ')).toBe('a\\\\')
  })

  test('keeps whitespace inside a long value', () => {
    const inside = `x${' '.repeat(100_000)}x`
    expect(trimCSSWhitespace(` ${inside} `)).toBe(inside)
  })
})

describe('replaceCSSURLs', () => {
  test('replaces the addresses it is given CSS for and keeps the rest as written', () => {
    const css = `/* url(a.png) */ .a { background: url( 'a.png' ) ,  url(b.png), red }`
    const replaced = replaceCSSURLs(css, (url) => (url === 'a.png' ? 'var(--a)' : undefined))
    expect(replaced).toBe('/* url(a.png) */ .a { background: var(--a) ,  url(b.png), red }')
  })
})
