import { describe, expect, test } from 'bun:test'
import { join } from 'node:path'

import { htmlToDesignDocument, type DesignDocument, type DesignElement } from '@open-pencil/dom-css'
import { createHTMLEngineRuntime, loadHTMLEngine } from '@open-pencil/html-engine'
import { computeStylesSync, createHTMLEngine } from '@open-pencil/html-engine/styles'
import { maxOf, minOf } from '@open-pencil/std/arrays'
import { FIXTURES } from '@open-pencil/test-support/paths'

import { engineWithInter } from './helpers/engine'

function elementById(document: DesignDocument, id: string): DesignElement {
  const walk = (nodes: DesignDocument['children']): DesignElement | undefined => {
    for (const node of nodes) {
      if (node.type !== 'element') continue
      if (node.attrs.id === id) return node
      const found = walk(node.children)
      if (found) return found
    }
    return undefined
  }
  const element = walk(document.children)
  if (!element) throw new Error(`No #${id}`)
  return element
}

async function styled(html: string, baseURL?: string) {
  return htmlToDesignDocument(html, {
    runtime: createHTMLEngineRuntime({ engine: engineWithInter, baseURL }),
    compute: { layout: true, viewport: { width: 800, height: 600 } }
  })
}

describe('the HTML engine runtime', () => {
  test('styles a col written outside a colgroup, and the rows after it', async () => {
    const element = (
      tagName: string,
      attrs: Record<string, string>,
      children: DesignElement[] = []
    ): DesignElement => ({
      type: 'element',
      tagName,
      attrs,
      children
    })
    // A document built without the HTML parser, which would have wrapped the col in a colgroup.
    const document: DesignDocument = {
      type: 'document',
      children: [
        element('table', {}, [
          element('col', { id: 'column', style: 'opacity: 0.5' }),
          element('tbody', {}, [
            element('tr', {}, [element('td', { id: 'cell', style: 'opacity: 0.25' })])
          ])
        ])
      ]
    }
    const styled = computeStylesSync(await createHTMLEngine(), document)

    expect(elementById(styled, 'column').computedStyle?.opacity).toBe('0.5')
    expect(elementById(styled, 'cell').computedStyle?.opacity).toBe('0.25')
  })

  test('gives each element its computed style and its box', async () => {
    const document = await styled(
      `<style>.row { display: flex; gap: 10px; overflow: hidden }</style>
      <div id="row" class="row"><div id="a" style="width:100px;height:50px"></div></div>`
    )
    const row = elementById(document, 'row')
    const a = elementById(document, 'a')

    expect(row.computedStyle).toMatchObject({ display: 'flex', overflow: 'hidden' })
    // The body's default 8px margin, as a browser lays it out.
    expect(row.layout?.box).toEqual({ x: 8, y: 8, width: 784, height: 50 })
    expect(a.layout?.box).toEqual({ x: 8, y: 8, width: 100, height: 50 })
  })

  test('gives sizes as the page set them, and the box layout gave them in layout', async () => {
    const document = await styled(
      `<style>.half { width: 50%; min-height: 20px; flex-basis: 30px }</style>
      <div id="auto">Text</div><div id="half" class="half"></div><div id="fixed" style="width:120px;max-width:none"></div>`
    )
    const sizes = (id: string) => {
      const style = elementById(document, id).computedStyle ?? {}
      return [
        style.width,
        style.height,
        style['min-height'],
        style['max-width'],
        style['flex-basis']
      ]
    }

    expect(sizes('auto')).toEqual(['auto', 'auto', 'auto', 'none', 'auto'])
    expect(sizes('half')).toEqual(['50%', 'auto', '20px', 'none', '30px'])
    expect(sizes('fixed')).toEqual(['120px', 'auto', 'auto', 'none', 'auto'])
    expect(elementById(document, 'half').layout?.box.width).toBe(392)
  })

  test('gives side margins as the page set them, so auto ones say where a block goes', async () => {
    const document = await styled(
      `<div id="centered" style="width:100px;margin:0 auto"></div><div id="end" style="width:100px;margin-left:auto;margin-right:4%"></div>`
    )
    const margins = (id: string) => {
      const style = elementById(document, id).computedStyle ?? {}
      return [style['margin-left'], style['margin-right']]
    }

    expect(margins('centered')).toEqual(['auto', 'auto'])
    expect(margins('end')).toEqual(['auto', '4%'])
    expect(elementById(document, 'centered').layout?.box.x).toBe(350)
  })

  test('gives a transform out of the plane as its functions, and a flat one as its matrix', async () => {
    const document = await styled(
      `<div id="scene" style="perspective:50em;transform-style:preserve-3d">
        <div id="turned" style="transform:rotateY(45deg) translateZ(2em);backface-visibility:hidden"></div>
        <div id="flat" style="transform:rotate(90deg)"></div>
      </div>`
    )
    const styleOf = (id: string) => elementById(document, id).computedStyle

    expect(styleOf('scene')).toMatchObject({
      perspective: '800px',
      'transform-style': 'preserve-3d'
    })
    expect(styleOf('turned')).toMatchObject({
      transform: 'rotateY(45deg) translateZ(32px)',
      'backface-visibility': 'hidden'
    })
    expect(styleOf('flat')?.transform).toStartWith('matrix(')
  })

  test('gives an inline element the box around its fragments, as a browser does', async () => {
    const document = await styled(
      `<p style="width:120px">Some words before <span id="s">a span that wraps onto the next line</span></p>`
    )
    const layout = elementById(document, 's').layout
    const fragments = layout?.fragments ?? []

    expect(fragments.length).toBeGreaterThan(1)
    const left = minOf(fragments.map((f) => f.x))
    const right = maxOf(fragments.map((f) => f.x + f.width))
    const top = minOf(fragments.map((f) => f.y))
    const bottom = maxOf(fragments.map((f) => f.y + f.height))
    expect(layout?.box).toEqual({ x: left, y: top, width: right - left, height: bottom - top })
  })

  test('applies media queries for the viewport it lays out in', async () => {
    const document = await styled(
      `<style>@media (max-width: 700px) { #nav { display: none } }</style><nav id="nav">Menu</nav>`
    )

    expect(elementById(document, 'nav').computedStyle?.display).toBe('block')
  })

  test('records an inline element by its boxes on each line', async () => {
    const document = await styled(
      '<p id="p" style="width:60px;font:16px sans-serif"><span id="s">one two three four</span></p>'
    )
    const span = elementById(document, 's')

    expect(span.layout?.fragments?.length).toBeGreaterThan(1)
    expect(span.layout?.lines).toBeUndefined()
  })

  test('records the words of each run of text on each line, and where each line starts', async () => {
    const document = await styled(
      `<p id="p" style="width: 220px; font: 16px/20px Inter">Swap <span id="box" style="display: inline-block; width: 60px">box</span> for text that runs on to the next line</p>`
    )
    const [before, , after] = elementById(document, 'p').children
    const box = elementById(document, 'box').layout?.box
    if (before?.type !== 'text' || after?.type !== 'text' || !box) throw new Error('Expected runs')
    const [line] = before.lines ?? []
    const [first, second] = after.lines ?? []
    const start = after.lineStarts?.[1] ?? 0

    // One line before the box, ending where it starts; the run after it starts on that line, past
    // the box, and wraps from the left.
    expect(before.lineStarts).toEqual([0])
    expect(line.x + line.width).toBeLessThan(box.x)
    expect(first.x).toBeGreaterThan(box.x + box.width - 1)
    expect(second.x).toBe(line.x)
    expect(after.text.slice(0, start).trim()).not.toBe('')
    expect(after.text.slice(start)).toMatch(/^\S/)
  })

  test('lays text out in a font registered under an alias by either name', async () => {
    const engine = await loadHTMLEngine()
    engine.resetFonts()
    engine.addFont(
      await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')).bytes(),
      'Brand'
    )
    const runtime = createHTMLEngineRuntime({ engine: async () => engine })
    const lines = async (family: string) => {
      const document = await htmlToDesignDocument(
        `<p id="p" style="font: 16px ${family}">Words</p>`,
        { runtime, compute: { layout: true, viewport: { width: 800, height: 600 } } }
      )
      return elementById(document, 'p').layout?.lines?.length ?? 0
    }

    expect(await lines('Brand')).toBe(1)
    expect(await lines("'Inter Variable'")).toBe(1)
    engine.resetFonts()
  })

  test('reports an inherited property a child resets to its initial value', async () => {
    const document = await styled(
      '<p style="text-transform:uppercase"><span id="s" style="text-transform:none">a</span></p>'
    )

    expect(elementById(document, 's').computedStyle?.['text-transform']).toBe('none')
  })

  test('pairs table rows through the tbody the parser inserts', async () => {
    const cell = (id: string): DesignElement => ({
      type: 'element',
      tagName: 'td',
      attrs: { id, style: 'width:40px;height:20px;padding:0' },
      children: []
    })
    const table: DesignDocument = {
      type: 'document',
      children: [
        {
          type: 'element',
          tagName: 'table',
          attrs: { id: 't', style: 'border-spacing:0' },
          children: [
            { type: 'element', tagName: 'tr', attrs: { id: 'r' }, children: [cell('a'), cell('b')] }
          ]
        }
      ]
    }
    const runtime = createHTMLEngineRuntime({ engine: engineWithInter })
    const document = await runtime.computeStyles(table, '', {
      layout: true,
      viewport: { width: 800, height: 600 }
    })

    expect(elementById(document, 'r').computedStyle?.display).toBe('table-row')
    expect(elementById(document, 'b').layout?.box.x).toBe(
      (elementById(document, 'a').layout?.box.x ?? 0) + 40
    )
  })

  test('gives a cell of a collapsed table half of each border it shares, as a browser does', async () => {
    const document = await styled(
      `<table id="t" style="border-collapse:collapse;border-spacing:0">
        <tr id="r"><td id="a" style="border:2px solid;padding:0;width:40px;height:20px"></td>
        <td id="b" style="border:2px solid;padding:0;width:40px;height:20px"></td></tr></table>`
    )
    const box = (id: string) => elementById(document, id).layout?.box
    const table = box('t')
    const [a, b] = [box('a'), box('b')]

    // The table holds the outer half of the outer borders, each cell the inner half of its own.
    expect(a).toMatchObject({
      x: (table?.x ?? 0) + 1,
      y: (table?.y ?? 0) + 1,
      width: 42,
      height: 22
    })
    // Cells sharing a border touch, its line centered on their edge.
    expect(b?.x).toBe((a?.x ?? 0) + 42)
    expect(box('r')).toMatchObject({ x: a?.x, width: 84, height: 22 })
  })

  test('borders a table and its cells by its border attribute, as a browser does', async () => {
    const document = await styled('<table id="t" border="2"><tr><td id="c">x</td></tr></table>')
    const border = (id: string) => {
      const style = elementById(document, id).computedStyle ?? {}
      return [style['border-top-width'], style['border-top-style']]
    }

    expect(border('t')).toEqual(['2px', 'outset'])
    expect(border('c')).toEqual(['1px', 'inset'])
  })

  test("reports a caption's side, which puts it above or below its table", async () => {
    const document = await styled(
      '<table><caption id="c" style="caption-side:bottom">x</caption><tr><td>a</td></tr></table>'
    )

    expect(elementById(document, 'c').computedStyle?.['caption-side']).toBe('bottom')
  })

  test("reports a grid item's alignment across, by its own or its grid's", async () => {
    const document = await styled(
      '<div style="display:grid;justify-items:center"><div id="a"></div><div id="b" style="justify-self:end"></div></div>'
    )

    expect(elementById(document, 'a').computedStyle?.['justify-self']).toBe('auto')
    expect(elementById(document, 'b').computedStyle?.['justify-self']).toBe('end')
  })

  test('reports the grid lines an item declares', async () => {
    const document = await styled(
      '<div style="display:grid"><div id="a" style="grid-column:span 2"></div><div id="b" style="grid-row:2 / 4"></div></div>'
    )
    const lines = (id: string, axis: string) => {
      const style = elementById(document, id).computedStyle ?? {}
      return [style[`grid-${axis}-start`], style[`grid-${axis}-end`]]
    }

    expect(lines('a', 'column')).toEqual(['span 2', 'auto'])
    expect(lines('b', 'row')).toEqual(['2', '4'])
  })

  test('reports the SVG paint a stylesheet gives a shape, its own color as currentcolor', async () => {
    const document = await styled(
      '<style>.icon path { fill: currentColor; stroke: rgb(0, 0, 255); stroke-width: 2 }</style><div style="color: rgb(204, 0, 0)"><svg class="icon"><path id="p" d="M0 0h1v1z"/></svg></div>'
    )
    const style = elementById(document, 'p').computedStyle ?? {}

    expect([style.fill, style.stroke, style['stroke-width']]).toEqual([
      'currentcolor',
      'rgb(0, 0, 255)',
      '2px'
    ])
  })

  test('reports a url() into the page as its fragment, as browsers do, and others resolved', async () => {
    const html =
      '<style>.a { fill: url(#fade); clip-path: url("#clip") } .b { fill: url(other.svg#fade) }</style><svg><path class="a" id="a" d="M0 0h1v1z"/><path class="b" id="b" d="M0 0h1v1z"/></svg>'
    for (const baseURL of [undefined, 'https://example.test/page.html']) {
      const document = await styled(html, baseURL)
      const style = (id: string) => elementById(document, id).computedStyle ?? {}

      expect([style('a').fill, style('a')['clip-path']]).toEqual(['url("#fade")', 'url("#clip")'])
      if (baseURL) expect(style('b').fill).toBe('url("https://example.test/other.svg#fade")')
    }
  })

  test("reports a presentation attribute's url() into the page as its fragment", async () => {
    const html =
      '<svg><g id="g" clip-path="url(#clip)"><path id="a" fill="url(#fade)" stroke="url(#edge) red" d="M0 0h1v1z"/></g></svg>'
    for (const baseURL of [undefined, 'https://example.test/page.html']) {
      const document = await styled(html, baseURL)
      const style = (id: string) => elementById(document, id).computedStyle ?? {}

      expect(style('g')['clip-path']).toBe('url("#clip")')
      expect(style('a').fill).toBe('url("#fade")')
      expect(style('a').stroke).toBe('url("#edge") rgb(255, 0, 0)')
    }
  })

  test("reports a linked stylesheet's url() into the page as its fragment", async () => {
    const runtime = createHTMLEngineRuntime({
      engine: engineWithInter,
      baseURL: 'https://example.test/page.html',
      fetch: async (url) =>
        url.endsWith('/styles/icons.css')
          ? {
              url,
              contentType: 'text/css',
              bytes: new TextEncoder().encode('.a { fill: url(#fade) }')
            }
          : null
    })
    const document = await htmlToDesignDocument(
      '<svg><path class="a" id="a" d="M0 0h1v1z"/></svg>',
      { runtime, cssText: '@import url("/styles/icons.css");' }
    )

    expect(elementById(document, 'a').computedStyle?.fill).toBe('url("#fade")')
  })

  test("pairs a shader layer's children past the still frame the serializer writes", async () => {
    const card: DesignDocument = {
      type: 'document',
      children: [
        {
          type: 'element',
          tagName: 'div',
          attrs: { id: 'card', style: 'position:relative;width:200px' },
          shader: {
            preset: { components: [{ type: 'Swirl' }] },
            frame: 'data:image/png;base64,AAAA'
          },
          children: [
            {
              type: 'element',
              tagName: 'p',
              attrs: { id: 'title', style: 'margin:0;height:30px' },
              children: []
            }
          ]
        }
      ]
    }
    const runtime = createHTMLEngineRuntime({ engine: engineWithInter })
    const document = await runtime.computeStyles(card, '', {
      layout: true,
      viewport: { width: 800, height: 600 }
    })

    expect(elementById(document, 'title').layout?.box.height).toBe(30)
  })

  test('reports a value a stylesheet sets back to its initial one over an inline style', async () => {
    const document = await styled(
      '<style>#box { opacity: 1 !important }</style><div id="box" style="opacity:0.5"></div>'
    )

    expect(elementById(document, 'box').computedStyle?.opacity).toBe('1')
  })

  test('pairs past SVG elements whose names the parser keeps mixed-case', async () => {
    const document = await styled(
      `<svg width="40" height="20"><defs><linearGradient id="g"></linearGradient></defs>
        <rect id="r" width="30" height="10" style="display:inline"></rect></svg>`
    )

    expect(elementById(document, 'g').computedStyle).toBeDefined()
    expect(elementById(document, 'r').computedStyle).toBeDefined()
  })

  test('counts a line of spaces where white space is kept', async () => {
    const document = await styled(
      '<pre id="p" style="font:16px sans-serif;margin:0">one\n   \ntwo</pre>'
    )

    expect(elementById(document, 'p').layout?.lines).toHaveLength(3)
  })

  test('passes each @font-face font the page loads to the host, decoded', async () => {
    const woff2 = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Faces.woff2')).bytes()
    const faces: { family: string; weight: number; italic: boolean; signature: string }[] = []
    const runtime = createHTMLEngineRuntime({
      engine: engineWithInter,
      baseURL: 'https://example.com/',
      fetch: async (url) => {
        if (url.endsWith('site.css')) {
          return {
            url,
            contentType: 'text/css; charset=utf-8',
            bytes: new TextEncoder().encode(
              '@font-face { font-family: Brand; src: url(fonts/brand.woff2); font-weight: 700 }'
            )
          }
        }
        return url.endsWith('brand.woff2') ? { url, bytes: woff2 } : null
      },
      onFontFace: (face) => {
        const signature = [...face.bytes.subarray(0, 4)].map((byte) => byte.toString(16)).join('')
        faces.push({ family: face.family, weight: face.weight, italic: face.italic, signature })
      }
    })
    await htmlToDesignDocument('<p style="font-family: Brand">Words</p>', {
      runtime,
      cssText: '@import url("site.css");'
    })

    // Decompressed from WOFF2 to TrueType, which starts with version 1.0.
    expect(faces).toEqual([{ family: 'Brand', weight: 700, italic: false, signature: '0100' }])
  })

  test('passes a font to every rule that loads it, from stylesheets of any name', async () => {
    const font = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')).bytes()
    const families: string[] = []
    const runtime = createHTMLEngineRuntime({
      engine: engineWithInter,
      baseURL: 'https://example.com/',
      // Served without a content type, under a name without `.css`: known as CSS because CSS imports it.
      fetch: async (url) => {
        if (url.endsWith('/styles')) {
          return {
            url,
            bytes: new TextEncoder().encode(
              `@font-face { font-family: Brand; src: url(brand.ttf) }
              @font-face { font-family: 'Brand Alias'; src: url(brand.ttf) }`
            )
          }
        }
        return url.endsWith('brand.ttf') ? { url, bytes: font } : null
      },
      onFontFace: (face) => {
        families.push(face.family)
      }
    })
    await htmlToDesignDocument('<p style="font-family: Brand">Words</p>', {
      runtime,
      cssText: '@import url("styles");'
    })

    expect(families.toSorted()).toEqual(['Brand', 'Brand Alias'])
  })

  test('leaves layout out unless asked', async () => {
    const document = await htmlToDesignDocument('<div id="box"></div>', {
      runtime: createHTMLEngineRuntime()
    })

    expect(elementById(document, 'box').layout).toBeUndefined()
  })
})
