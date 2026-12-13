import { readFileSync } from 'node:fs'

import type { Page } from '@playwright/test'

import {
  parseHTMLDocument,
  type DesignDocument,
  type DesignElement,
  type DesignNode
} from '@open-pencil/dom-css'

import {
  browserImportedLayers,
  browserImportedLayerSummaries,
  browserRuntimeComputeStyles
} from '#tests/helpers/dom-css/browser'
import { testPath } from '#tests/helpers/paths'

import { expect, test } from '../fixtures'

const VIEWPORT = { width: 800, height: 600 }

function elements(nodes: readonly DesignNode[]): DesignElement[] {
  return nodes.flatMap((node) =>
    node.type === 'element' ? [node, ...elements(node.children)] : []
  )
}

function byId(document: DesignDocument, id: string): DesignElement {
  const element = elements(document.children).find((node) => node.attrs.id === id)
  if (!element) throw new Error(`No element #${id}`)
  return element
}

/** Resolves once the page has drawn two more frames. */
function afterTwoFrames(page: Page) {
  return page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      })
  )
}

function captured(page: Page, html: string, css: string) {
  const document = parseHTMLDocument(html)
  return browserRuntimeComputeStyles(page, document, css, {
    layout: true,
    viewport: VIEWPORT
  })
}

test.describe('@open-pencil/dom-css browser layout capture', () => {
  test('records grid and flex boxes in document coordinates', async ({ page }) => {
    const document = await captured(
      page,
      `<section id="grid"><div id="a"></div><div id="b"></div></section>
       <div id="row"><span id="c">x</span><span id="d">y</span></div>`,
      `body { margin: 0 }
       #grid { display: grid; grid-template-columns: 100px 1fr; gap: 20px; padding: 10px; height: 50px }
       #row { display: flex; gap: 8px; padding-left: 50vw }
       #row span { display: block; width: 30px; height: 30px }`
    )

    expect(byId(document, 'grid').layout?.box).toEqual({ x: 0, y: 0, width: 800, height: 70 })
    expect(byId(document, 'a').layout?.box).toEqual({ x: 10, y: 10, width: 100, height: 50 })
    expect(byId(document, 'b').layout?.box).toEqual({ x: 130, y: 10, width: 660, height: 50 })
    expect(byId(document, 'c').layout?.box).toEqual({ x: 400, y: 70, width: 30, height: 30 })
    expect(byId(document, 'd').layout?.box).toEqual({ x: 438, y: 70, width: 30, height: 30 })
  })

  test('records the words of each run of text on each line, and where each line starts', async ({
    page
  }) => {
    const document = await captured(
      page,
      `<p id="p">Swap <span id="box">box</span> for text that runs on to the next line</p>`,
      `body { margin: 0 }
       p { width: 220px; font: 16px/20px sans-serif }
       #box { display: inline-block; width: 60px }`
    )
    const paragraph = byId(document, 'p')
    const [before, , after] = paragraph.children
    const box = byId(document, 'box').layout?.box
    if (before?.type !== 'text' || after?.type !== 'text' || !box) throw new Error('Expected runs')
    const [first, second] = after.lines ?? []

    // One line before the box; the run after it starts past the box and wraps from the left.
    expect(before.lines).toHaveLength(1)
    expect(before.lineStarts).toEqual([0])
    expect(first?.x).toBeGreaterThanOrEqual(box.x + box.width - 1)
    expect(first?.y).toBe(before.lines?.[0]?.y)
    expect(second?.x).toBe(0)
    const start = after.lineStarts?.[1] ?? 0
    expect(after.text.slice(0, start).trim().length).toBeGreaterThan(0)
    expect(after.text.slice(start)).toMatch(/^\S/)
  })

  test('starts each line of wrapped text without spaces at its first character', async ({
    page
  }) => {
    const document = await captured(
      page,
      `<p id="p"><span id="box">box</span> 日本語の文章が次の行まで続いて折り返します</p>`,
      `body { margin: 0 }
       p { width: 120px; font: 16px/20px sans-serif }
       #box { display: inline-block; width: 40px }`
    )
    const [, after] = byId(document, 'p').children
    if (after?.type !== 'text') throw new Error('Expected a run')
    const start = after.lineStarts?.[1] ?? 0

    // The second line starts inside the words, past the first line's characters.
    expect(after.lines?.length).toBeGreaterThan(1)
    expect(start).toBeGreaterThan(after.text.length - after.text.trimStart().length)
    expect(after.text.slice(start)).toMatch(/^\S/)
  })

  test('places sections after a script where the page laid them out', async ({ page }) => {
    // Text either side of a dropped <script> is two nodes in the parsed page and one in the
    // sandbox, which must not shift the sections after it onto the wrong boxes.
    const layers = await browserImportedLayers(
      page,
      `<style>body { margin: 0 } section { height: 100px }</style>
       <section id="first"></section>
       <script>void 0</script>
       <section id="second"></section>
       <footer id="last" style="height: 40px"></footer>`,
      VIEWPORT
    )
    const at = (id: string) => layers.find((layer) => layer.id === id)?.layer

    expect(at('first')).toMatchObject({ y: 0, height: 100 })
    expect(at('second')).toMatchObject({ y: 100, height: 100 })
    expect(at('last')).toMatchObject({ y: 200, width: 800, height: 40 })
  })

  test('lays out ::before and ::after as layers of their own', async ({ page }) => {
    const layers = await browserImportedLayerSummaries(
      page,
      `<style>
        body { margin: 0; font-size: 14px }
        .link::after { content: " " attr(data-mark) }
        .done::before { content: "✓ " / "Complete" }
        .rule::before { content: ""; display: block; width: 1px; height: 24px; background: #ccc }
      </style>
      <p><a class="link" data-mark="↗">GitHub</a></p>
      <p class="done">Shipped</p>
      <div class="rule"></div>`,
      VIEWPORT
    )

    // An inline ::after runs on in its element's text; a block ::before is a box of its own.
    expect(layers.some((layer) => layer.type === 'TEXT' && layer.text === 'GitHub ↗')).toBe(true)
    // Text after the slash is alternative text for assistive technology, which is not shown.
    expect(layers.some((layer) => layer.type === 'TEXT' && layer.text === '✓ Shipped')).toBe(true)
    expect(layers.find((layer) => layer.name === '::before')).toMatchObject({
      width: 1,
      height: 24
    })
  })

  test('shows what a text field holds: its value, else its placeholder', async ({ page }) => {
    const layers = await browserImportedLayerSummaries(
      page,
      `<style>body { margin: 0; font-size: 14px } input { width: 200px; padding: 8px; border: 1px solid #ccc }</style>
      <input type="email" placeholder="you@example.com">
      <input value="Night Drive">
      <input value="Hidden" style="display: none">
      <input type="checkbox">`,
      VIEWPORT
    )
    const texts = layers.filter((layer) => layer.type === 'TEXT').map((layer) => layer.text)

    expect(texts).toEqual(['you@example.com', 'Night Drive'])
    // The text sits in the field's content box, not in a second bordered box inside it.
    const fieldText = layers.filter(
      (layer) => layer.name === '::placeholder' || layer.name === '::value'
    )
    expect(fieldText.map((layer) => layer.paints)).toEqual([0, 0])
  })

  test('centers a field’s line of text however tall its box, as browsers do', async ({ page }) => {
    const layers = await browserImportedLayerSummaries(
      page,
      `<style>body { margin: 0 } input { box-sizing: border-box; height: 41px; padding: 16px 12px; font: 16px/24px sans-serif }</style>
      <input placeholder="Search articles">`,
      VIEWPORT
    )
    const field = layers.find((layer) => layer.name === 'input')
    const text = layers.find((layer) => layer.name === '::placeholder')

    // The 24px line overflows the 9px content box, and sits centered on it rather than below.
    expect(text?.height).toBe(24)
    expect((text?.y ?? 0) + (text?.height ?? 0) / 2).toBeCloseTo(
      (field?.y ?? 0) + (field?.height ?? 0) / 2,
      0
    )
  })

  test('breaks balanced text where the browser does', async ({ page }) => {
    const title = 'About custom domains and GitHub Pages'
    const layers = await browserImportedLayerSummaries(
      page,
      `<style>body { margin: 0 } h3 { width: 300px; margin: 0; font: 600 20px/24px sans-serif }</style>
      <h3 style="text-wrap: balance">${title}</h3><h3>${title}</h3>`,
      VIEWPORT
    )
    const [balanced, filled] = layers.filter((layer) => layer.type === 'TEXT')

    // Two lines either way; balanced, the first breaks early, so its widest line is narrower.
    expect(balanced?.height).toBe(filled?.height)
    expect(balanced?.width).toBeLessThan((filled?.width ?? 0) - 20)
  })

  test('reads text a framework’s comment splits as one run', async ({ page }) => {
    const layers = await browserImportedLayerSummaries(
      page,
      `<style>body { margin: 0 } .label { padding: 2px; background: #eee }</style>
      <span class="label">Category<!-- -->:</span>`,
      VIEWPORT
    )

    expect(layers.filter((layer) => layer.type === 'TEXT').map((layer) => layer.text)).toEqual([
      'Category:'
    ])
  })

  test('runs none of the page’s event handlers', async ({ page }) => {
    await browserImportedLayerSummaries(
      page,
      `<img src="missing.png" onerror="top.openPencilImportRan = true"><svg onload="top.openPencilImportRan = true"></svg>`,
      VIEWPORT
    )

    expect(await page.evaluate(() => 'openPencilImportRan' in window)).toBe(false)
  })

  test('numbers generated content with the page’s CSS counters', async ({ page }) => {
    const layers = await browserImportedLayerSummaries(
      page,
      `<style>
        body { margin: 0; font-size: 14px }
        .steps { counter-reset: step; list-style: none; margin: 0; padding: 0 }
        .steps > li::before { counter-increment: step; content: counter(step) }
        .toc, .toc ol { counter-reset: part; list-style: none; padding: 0 }
        .toc li::before { counter-increment: part; content: counters(part, ".") " " }
      </style>
      <ol class="steps"><li>Create</li><li>Push</li><li>Visit</li></ol>
      <ol class="toc"><li>Intro<ol><li>Setup</li><li>Usage</li></ol></li><li>Next</li></ol>`,
      VIEWPORT
    )
    const texts = layers.filter((layer) => layer.type === 'TEXT').map((layer) => layer.text)

    // Each inline ::before runs on in its item's text, numbered as the page numbers it.
    expect(texts).toEqual(
      expect.arrayContaining(['1Create\n2Push\n3Visit', '1.1 Setup\n1.2 Usage', '2 Next'])
    )
  })

  test('counts as CSS scopes counters, from the body, past hidden elements', async ({ page }) => {
    const layers = await browserImportedLayerSummaries(
      page,
      `<style>
        body { margin: 0; font-size: 14px; counter-reset: step 5 }
        .step::before { counter-increment: step; content: counter(step) " " }
        .hidden { display: none }
        .tick { counter-increment: tick }
        .ticks::before { content: "ticks " counter(tick) }
      </style>
      <p class="step hidden">Hidden</p>
      <p class="step">Shown</p>
      <section><span class="tick"></span></section>
      <p class="ticks"></p>`,
      VIEWPORT
    )
    const texts = layers.filter((layer) => layer.type === 'TEXT').map((layer) => layer.text)

    // The body starts at 5 and the hidden step does not count; a counter the section's span made
    // ends with the section.
    expect(texts).toEqual(expect.arrayContaining(['6 Shown', 'ticks 0']))
  })

  test('keeps auto side margins, which center or end-align a block', async ({ page }) => {
    const document = await captured(
      page,
      `<div id="centered"></div><div id="end"></div>`,
      `body { margin: 0 }
       div { width: 200px; height: 10px }
       #centered { margin: 0 auto }
       #end { margin-left: auto; margin-right: 10px }`
    )
    const style = (id: string) => byId(document, id).computedStyle ?? {}

    expect(style('centered')['margin-left']).toBe('auto')
    expect(style('centered')['margin-right']).toBe('auto')
    expect(style('end')['margin-left']).toBe('auto')
    expect(style('end')['margin-right']).not.toBe('auto')
    expect(byId(document, 'centered').layout?.box.x).toBe(300)
  })

  test('applies body rules to the top-level elements', async ({ page }) => {
    const document = await captured(
      page,
      `<header id="h"></header><main id="m"></main>`,
      `body { display: flex; gap: 10px; margin: 0 }
       body > * { width: 40px; height: 20px }`
    )

    expect(byId(document, 'h').layout?.box).toEqual({ x: 0, y: 0, width: 40, height: 20 })
    expect(byId(document, 'm').layout?.box).toEqual({ x: 50, y: 0, width: 40, height: 20 })
  })

  test('records boxes before transforms and keeps the computed transform', async ({ page }) => {
    const document = await captured(
      page,
      `<div id="turned"></div>`,
      `body { margin: 0 }
       #turned { width: 100px; height: 40px; margin: 20px; transform: rotate(45deg); transition: transform 1s }`
    )
    const turned = byId(document, 'turned')

    expect(turned.layout?.box).toEqual({ x: 20, y: 20, width: 100, height: 40 })
    expect(turned.computedStyle?.transform).toMatch(/^matrix\(0\.707/)
  })

  test('records inline fragments and the lines of text', async ({ page }) => {
    const document = await captured(
      page,
      `<p id="p">aaaa <b id="b">bbbb cccc</b> dddd</p>`,
      `body { margin: 0 }
       p { margin: 0; width: 4ch; font: 20px/30px monospace }`
    )
    const paragraph = byId(document, 'p')
    const bold = byId(document, 'b')

    const lines = paragraph.layout?.lines ?? []
    expect(lines).toHaveLength(4)
    expect(lines.map((line) => Math.round(line.y - lines[0].y))).toEqual([0, 30, 60, 90])
    expect(lines.every((line) => line.x === 0)).toBe(true)
    // Line boxes, as tall as the line height, rather than the area the glyphs cover.
    expect(lines.map((line) => [line.y, line.height])).toEqual([
      [0, 30],
      [30, 30],
      [60, 30],
      [90, 30]
    ])

    const fragments = bold.layout?.fragments ?? []
    expect(fragments).toHaveLength(2)
    // One fragment in each of the two lines the bold text spans.
    const lineOf = (y: number) => lines.findIndex((line) => y >= line.y && y < line.y + line.height)
    expect(fragments.map((fragment) => lineOf(fragment.y))).toEqual([1, 2])
    expect(bold.layout?.lines).toBeUndefined()
  })

  test('measures line boxes apart from the page’s styles, no shorter than the block’s', async ({
    page
  }) => {
    const document = await captured(
      page,
      `<p id="p">x</p><p id="small"><span>x</span></p>`,
      `body { margin: 0 }
       div, * { height: 120px }
       p { height: auto; margin: 0; font: 20px/30px monospace }
       span { height: auto; line-height: 10px }`
    )
    const line = (id: string) => byId(document, id).layout?.lines?.[0]

    // A page rule for every element leaves the line boxes as tall as the line height.
    expect(line('p')).toMatchObject({ y: 0, height: 30 })
    // A run with a smaller line height still sits in a line as tall as its block's.
    expect(line('small')).toMatchObject({ y: 30, height: 30 })
  })

  test('sets each line box as the browser does, by line height and vertical alignment', async ({
    page
  }) => {
    const document = await captured(
      page,
      `<p id="tight">x</p>
       <p id="nested"><span style="line-height:80px"><span style="line-height:10px">x</span></span></p>
       <p id="raised"><span style="line-height:10px;vertical-align:10px">x</span></p>
       <p id="lowered"><span style="line-height:10px;vertical-align:-25%">x</span> y</p>
       <p id="padded"><span style="padding:30px 0;border:5px solid"><span style="line-height:10px">x</span></span></p>`,
      `body { margin: 0 }
       p { margin: 0; font: 20px/40px monospace }
       #tight { line-height: 0 }`
    )
    // A block of one line is as tall as its line box, which says where the line is; an inline
    // element's padding and borders do not make it taller.
    for (const id of ['tight', 'nested', 'raised', 'lowered', 'padded']) {
      const block = byId(document, id).layout
      const [line] = block?.lines ?? []
      expect({ id, y: line.y, height: line.height }).toEqual({
        id,
        y: block?.box.y,
        height: block?.box.height
      })
    }
  })

  test('waits for web fonts before recording layout', async ({ page }) => {
    const origin = new URL(test.info().project.use.baseURL ?? '').origin
    const font = `${origin}/packages/core/assets/CaveatVariable.woff2`
    const face = `@font-face { font-family: Hand; src: url(${JSON.stringify(font)}) format('woff2') }`
    const text = 'Handwritten words'
    const document = await captured(
      page,
      `<span id="words">${text}</span>`,
      `${face} body { margin: 0 } #words { display: inline-block; font: 40px Hand, monospace }`
    )
    // The same words measured once the font has certainly loaded.
    const loaded = await page.evaluate(
      async ({ css, words }) => {
        const style = window.document.createElement('style')
        style.textContent = `${css} #probe { display: inline-block; font: 40px Hand, monospace }`
        const probe = window.document.createElement('span')
        probe.id = 'probe'
        probe.textContent = words
        window.document.head.append(style)
        window.document.body.append(probe)
        await window.document.fonts.load('40px Hand')
        const width = probe.getBoundingClientRect().width
        probe.remove()
        style.remove()
        return width
      },
      { css: face, words: text }
    )

    expect(byId(document, 'words').layout?.box.width).toBeCloseTo(loaded, 0)
  })

  test('waits for images before recording layout', async ({ page }) => {
    // Served two frames after it is asked for, so layout is read before it arrives unless the
    // capture waits for it.
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="50" height="30"></svg>'
    await page.route('https://images.test/late.svg', async (route) => {
      await afterTwoFrames(page)
      await route.fulfill({ contentType: 'image/svg+xml', body: svg })
    })
    const document = await captured(
      page,
      '<img id="pic" src="https://images.test/late.svg"><div id="after"></div>',
      'body { margin: 0 } img { display: block } #after { height: 10px }'
    )

    expect(byId(document, 'pic').layout?.box).toEqual({ x: 0, y: 0, width: 50, height: 30 })
    expect(byId(document, 'after').layout?.box.y).toBe(30)
  })

  test('loads lazy images below the view before recording layout', async ({ page }) => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"></svg>'
    await page.route('https://images.test/lazy.svg', async (route) => {
      await afterTwoFrames(page)
      await route.fulfill({ contentType: 'image/svg+xml', body: svg })
    })
    const document = await captured(
      page,
      '<div id="spacer"></div><img id="lazy" loading="lazy" src="https://images.test/lazy.svg">',
      'body { margin: 0 } #spacer { height: 3000px } img { display: block }'
    )

    expect(byId(document, 'lazy').layout?.box).toEqual({ x: 0, y: 3000, width: 40, height: 20 })
  })

  test('leaves layout out unless asked', async ({ page }) => {
    const document = parseHTMLDocument('<div id="plain"></div>')
    const computed = await browserRuntimeComputeStyles(page, document, '')

    expect(byId(computed, 'plain').layout).toBeUndefined()
  })
})

test.describe('HTML import from the browser layout', () => {
  const landing = readFileSync(testPath('fixtures', 'dom-css', 'landing.html'), 'utf8')

  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 600, height: 800 }
  ]) {
    test(`puts each element's layer where the browser laid it out at ${viewport.width}px`, async ({
      page
    }) => {
      const layers = await browserImportedLayers(page, landing, viewport)

      expect(layers.map((layer) => layer.id)).toEqual(
        expect.arrayContaining(['nav', 'hero', 'title', 'cta', 'art', 'cards', 'media', 'card-3'])
      )
      for (const { id, type, captured, layer, widestLine } of layers) {
        // Text on one line sizes to its words in the editor's font, so only its place is the page's.
        const keys =
          type === 'TEXT' ? (['x', 'y'] as const) : (['x', 'y', 'width', 'height'] as const)
        for (const key of keys) {
          expect(Math.abs(layer[key] - captured[key]), `${id} ${key}`).toBeLessThanOrEqual(1)
        }
        // Wrapped text spans its lines, which balanced text may keep narrower than its element.
        if (type === 'TEXT' && widestLine !== undefined) {
          expect(layer.width, `${id} width`).toBeGreaterThanOrEqual(widestLine - 1)
          expect(layer.width, `${id} width`).toBeLessThanOrEqual(captured.width + 1)
        }
      }
    })
  }

  test('keeps a table with collapsed borders in auto layout where the browser laid it out', async ({
    page
  }) => {
    // Boxes of a fixed size, not text, so where the cells' content goes does not depend on fonts.
    const cell = (id: string) =>
      `<td id="${id}"><div style="width:${id.length * 20}px;height:12px"></div></td>`
    const layers = await browserImportedLayers(
      page,
      `<style>body { margin: 0 } table { border-collapse: collapse; border: 4px solid #a2a9b1 }
        td { border: 4px solid #a2a9b1; padding: 3px 6px }</style>
      <table id="table"><tbody id="body"><tr id="first">${cell('a')}${cell('bb')}</tr>
      <tr id="second">${cell('ccc')}${cell('d')}</tr></tbody></table>`,
      VIEWPORT
    )

    expect(layers.map((layer) => layer.id)).toEqual([
      'table',
      'body',
      'first',
      'a',
      'bb',
      'second',
      'ccc',
      'd'
    ])
    for (const { id, captured, layer, layoutMode } of layers) {
      expect(layoutMode, id).not.toBe('NONE')
      for (const key of ['x', 'y', 'width', 'height'] as const) {
        expect(Math.abs(layer[key] - captured[key]), `${id} ${key}`).toBeLessThanOrEqual(0.5)
      }
    }
  })

  test('follows the page’s media queries at the import viewport', async ({ page }) => {
    const wide = await browserImportedLayers(page, landing, { width: 1280, height: 800 })
    const narrow = await browserImportedLayers(page, landing, { width: 600, height: 800 })
    const art = (layers: typeof wide) => layers.find((layer) => layer.id === 'art')?.layer
    const copy = (layers: typeof wide) => layers.find((layer) => layer.id === 'copy')?.layer

    // Two grid columns side by side when wide; one column, art below the copy, when narrow.
    expect(art(wide)?.y).toBe(copy(wide)?.y)
    expect(art(narrow)?.y).toBeGreaterThan((copy(narrow)?.y ?? 0) + (copy(narrow)?.height ?? 0))
  })
})
