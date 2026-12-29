import { describe, expect, test } from 'bun:test'

import { assetFiles } from '#dom-css/export/bundle/files'
import { serializeHTML } from '#dom-css/export/html'
import type { DesignNode } from '#dom-css/types'

import { SceneGraph } from '@open-pencil/scene-graph'
import { imageDataURL, parseDataURL, svgDataURL } from '@open-pencil/scene-graph/images'

const PIXEL = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89
])

const image = (src: string): DesignNode => ({
  type: 'element',
  tagName: 'img',
  attrs: { src },
  children: []
})

/** The images' markup once their files move under `page.assets`, and the files moved. */
function extracted(sources: string[]) {
  const assets = assetFiles('page.assets')
  const children = sources.map(image).map(assets.extract)
  return { html: serializeHTML({ type: 'document', children }), files: assets.files }
}

describe('asset files', () => {
  test('moves a raster image to a file named for its type, once', () => {
    const src = imageDataURL(PIXEL)
    const { html, files } = extracted([src, src])
    expect(files).toEqual([{ path: 'page.assets/images/image-1.png', content: PIXEL }])
    expect(html).toBe(
      '<img src="page.assets/images/image-1.png"><img src="page.assets/images/image-1.png">'
    )
  })

  test("moves a stylesheet's pictures too, named from the folder it is in", () => {
    const css = `.card{background-image:url("${imageDataURL(PIXEL)}")}`
    const assets = assetFiles('page.assets')
    expect(assets.extractCSS(css)).toBe(
      '.card{background-image:url("page.assets/images/image-1.png")}'
    )
    expect(assets.extractCSS(css, 'page.assets')).toBe(
      '.card{background-image:url("images/image-1.png")}'
    )
    expect(assets.extractCSS(css.replaceAll('"', "'"))).toBe(assets.extractCSS(css))
    expect(assets.files).toHaveLength(1)
  })

  test('reads a `url()` however CSS writes it, and changes nothing around it', () => {
    const src = imageDataURL(PIXEL)
    const assets = assetFiles('page.assets')
    const css = (url: string) =>
      `/* url(${src}) */\n.a\\[url\\(x\\)\\] { --photo: ${url};\n  background: red ${url} , url(#b) }`
    const expected = css('url("page.assets/images/image-1.png")').replace(
      /^.*\n/,
      `/* url(${src}) */\n`
    )
    for (const url of [`url(${src})`, `url( '${src}' )`, `URL("${src}")`])
      expect(assets.extractCSS(css(url))).toBe(expected)
    expect(assets.files).toHaveLength(1)
  })

  test('names an AVIF file for its type', () => {
    const src =
      'data:image/avif;base64,AAAAHGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZgAAAOltZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAAA5waXRtAAAAAAABAAAAHmlsb2MAAAAARAAAAQABAAAAAQAAAQ0AAAAaAAAAKGlpbmYAAAAAAAEAAAAaaW5mZQIAAAAAAQAAYXYwMUNvbG9yAAAAAGhpcHJwAAAASWlwY28AAAAUaXNwZQAAAAAAAAAlAAAAFQAAAA5waXhpAAAAAAEIAAAADGF2MUOBABwAAAAAE2NvbHJuY2x4AAEAAgAGgAAAABdpcG1hAAAAAAAAAAEAAQQBAoMEAAAAIm1kYXQSAAoGGBUkowqAMg4f8P/xQOlFjYHjUiqlgA=='
    const bytes = parseDataURL(src)?.bytes ?? new Uint8Array()
    expect(bytes.length).toBe(295)
    expect(extracted([src]).files).toEqual([
      { path: 'page.assets/images/image-1.avif', content: bytes }
    ])
  })

  test('keeps SVG, types without an extension, and data URLs it cannot decode inline', () => {
    const svg = svgDataURL(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
    )
    const base64SVG =
      'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciLz4='
    const bmp = imageDataURL(PIXEL).replace('image/png', 'image/bmp')
    const escaped = `data:image/png,${Array.from(PIXEL, (byte) => `%${byte.toString(16).padStart(2, '0')}`).join('')}`
    const sources = [svg, base64SVG, bmp, escaped, 'data:image/png;base64,iVBORw0KG']
    expect(extracted(sources)).toEqual({
      html: serializeHTML({ type: 'document', children: sources.map(image) }),
      files: []
    })
  })

  test("moves a shader's still frame too", () => {
    const src = imageDataURL(PIXEL)
    const assets = assetFiles('page.assets')
    const shaded: DesignNode = {
      type: 'element',
      tagName: 'div',
      attrs: {},
      children: [],
      shader: { preset: { components: [{ type: 'Plasma' }] }, frame: src }
    }
    const [moved] = [shaded].map(assets.extract)
    expect(moved?.type === 'element' && moved.shader?.frame).toBe('page.assets/images/image-1.png')
    expect(assets.files).toEqual([{ path: 'page.assets/images/image-1.png', content: PIXEL }])
  })

  const styled = (inlineStyle: Record<string, string>, drawn = false): DesignNode => ({
    type: 'element',
    tagName: 'div',
    attrs: {},
    inlineStyle,
    children: [],
    ...(drawn && { sourceSceneNode: new SceneGraph().getPages()[0] })
  })
  const styleOf = (node: DesignNode) => (node.type === 'element' ? node.inlineStyle : undefined)
  const SVG = svgDataURL('<svg xmlns="http://www.w3.org/2000/svg"></svg>')

  test("names a style's picture by its file, from the folder the stylesheet is in", () => {
    const assets = assetFiles('page.assets')
    const image = `url('${imageDataURL(PIXEL)}'), linear-gradient(red, red)`
    expect(styleOf(assets.extract(styled({ 'background-image': image })))).toEqual({
      'background-image': 'url("images/image-1.png"), linear-gradient(red, red)'
    })
    expect(assets.files).toEqual([{ path: 'page.assets/images/image-1.png', content: PIXEL }])
    expect(assets.inlineImages()).toBe('')
  })

  test('moves an SVG background only from a layer the projection drew', () => {
    const assets = assetFiles('page.assets')
    const background = { 'background-image': `url('${SVG}')` }
    expect(styleOf(assets.extract(styled(background)))).toEqual({
      'background-image': 'var(--op-image-1)'
    })
    expect(assets.files).toEqual([])
    expect(styleOf(assets.extract(styled(background, true)))).toEqual({
      'background-image': 'url("images/image-1.svg")'
    })
    expect(assets.files.map((file) => file.path)).toEqual(['page.assets/images/image-1.svg'])
  })

  test('keeps masks in the stylesheet, declared once, as a page opened from disk needs', () => {
    const assets = assetFiles('page.assets')
    const mask = styled({ 'mask-image': `url('${SVG}')` }, true)
    for (const node of [mask, mask]) {
      expect(styleOf(assets.extract(node))).toEqual({ 'mask-image': 'var(--op-image-1)' })
    }
    expect(assets.inlineImages()).toBe(`:root{--op-image-1:url('${SVG}')}`)
    expect(assets.files).toEqual([])
  })

  test('leaves an attribute named like an object property as it is', () => {
    const src = imageDataURL(PIXEL)
    const assets = assetFiles('page.assets')
    const node: DesignNode = {
      type: 'element',
      tagName: 'div',
      attrs: { constructor: src, toString: src },
      children: []
    }
    expect(assets.extract(node)).toEqual(node)
    expect(assets.files).toEqual([])
  })
})
