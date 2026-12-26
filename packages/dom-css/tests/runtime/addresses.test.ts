import { describe, expect, test } from 'bun:test'

import { resolveCSSAddresses, resolveDocumentAddresses } from '#dom-css/runtime/addresses'

import type { DesignElement } from '@open-pencil/dom-css'

const PAGE = 'https://example.com/blog/post.html'

function element(
  tagName: string,
  attrs: Record<string, string>,
  rest: Partial<DesignElement> = {}
): DesignElement {
  return { type: 'element', tagName, attrs, children: [], ...rest }
}

/** The attributes of `source` once a page's addresses are resolved. */
function resolvedAttrs(source: DesignElement): Record<string, string> | undefined {
  const [node] = resolveDocumentAddresses({ type: 'document', children: [source] }, PAGE).children
  return node?.type === 'element' ? node.attrs : undefined
}

describe('addresses in CSS', () => {
  test.each([
    ['@import "a.css" screen;', '@import "https://example.com/blog/a.css" screen;'],
    ['@import url("/a.css");', '@import url("https://example.com/a.css");'],
    ['a { background: url(../b.png) }', 'a { background: url(https://example.com/b.png) }'],
    ['--hero: url( "b.png" )', '--hero: url( "https://example.com/blog/b.png" )'],
    [String.raw`u\72l("b.png")`, String.raw`u\72l("https://example.com/blog/b.png")`],
    [String.raw`@im\70ort "a.css";`, String.raw`@im\70ort "https://example.com/blog/a.css";`],
    ['url(//cdn.test/b.png)', 'url(https://cdn.test/b.png)'],
    [
      'image-set("b.png" type("image/png") 1x)',
      'image-set("https://example.com/blog/b.png" type("image/png") 1x)'
    ]
  ])('%s', (css, resolved) => {
    expect(resolveCSSAddresses(css, PAGE)).toBe(resolved)
  })

  test.each([
    'fill: url(#gradient)',
    'mask: url("#mask")',
    'background: url(data:image/png;base64,AAAA)',
    'background: url(https://cdn.test/b.png)',
    'src: local("Inter") format("woff2")',
    'a::before { content: "b.png" } /* url(b.png) */',
    '@supports (x: y) { @future "x.css" { a: ??? } }'
  ])('stay as written: %s', (css) => {
    expect(resolveCSSAddresses(css, PAGE)).toBe(css)
  })
})

describe('addresses in markup', () => {
  test('resolve each picture an element loads', () => {
    expect(resolvedAttrs(element('img', { src: 'a.png', srcset: 'a.png, /b.png 2x' }))).toEqual({
      src: 'https://example.com/blog/a.png',
      srcset: 'https://example.com/blog/a.png, https://example.com/b.png 2x'
    })
    expect(resolvedAttrs(element('video', { poster: '/p.jpg' }))).toEqual({
      poster: 'https://example.com/p.jpg'
    })
    expect(resolvedAttrs(element('use', { href: '/icons.svg#star' }))).toEqual({
      href: 'https://example.com/icons.svg#star'
    })
  })

  test('keep the src a sheet may match, and load the picture from srcset', () => {
    expect(resolvedAttrs(element('img', { src: 's.gif' }))).toEqual({
      src: 's.gif',
      srcset: 'https://example.com/blog/s.gif 1x'
    })
    const full = { src: 'https://cdn.test/s.gif' }
    expect(resolvedAttrs(element('img', full))).toEqual(full)
    expect(resolvedAttrs(element('img', { src: 'a.png?k=b,' }))).toEqual({
      src: 'https://example.com/blog/a.png?k=b,'
    })
  })

  test('resolve the files SVG attributes name in url(), and keep references into the page', () => {
    expect(resolvedAttrs(element('rect', { mask: 'url(/m.svg#a)', fill: 'url(#paint)' }))).toEqual({
      mask: 'url(https://example.com/m.svg#a)',
      fill: 'url(#paint)'
    })
  })

  test('keep a data URL in a srcset whole, commas included', () => {
    const srcset = 'data:image/svg+xml,%3Csvg/%3E 1x, b.png 2x'
    expect(resolvedAttrs(element('source', { srcset }))).toEqual({
      srcset: 'data:image/svg+xml,%3Csvg/%3E 1x, https://example.com/blog/b.png 2x'
    })
  })

  test('read a srcset of many commas in one pass', () => {
    const srcset = `${','.repeat(200_000)}b.png`
    expect(resolvedAttrs(element('img', { srcset }))?.srcset).toEndWith(
      ',https://example.com/blog/b.png'
    )
  })

  test('leave links and references into the page as written', () => {
    expect(resolvedAttrs(element('a', { href: '/about' }))).toEqual({ href: '/about' })
    expect(resolvedAttrs(element('use', { href: '#star' }))).toEqual({ href: '#star' })
  })

  test('resolve nested elements and inline styles, and leave the source document alone', () => {
    const source = element(
      'div',
      {},
      {
        children: [element('p', {}, { inlineStyle: { 'background-image': 'url("a.png")' } })]
      }
    )
    const before = structuredClone(source)

    const resolved = resolveDocumentAddresses({ type: 'document', children: [source] }, PAGE)

    expect(resolved.children).toMatchObject([
      {
        children: [{ inlineStyle: { 'background-image': 'url("https://example.com/blog/a.png")' } }]
      }
    ])
    expect(source).toEqual(before)
  })
})
