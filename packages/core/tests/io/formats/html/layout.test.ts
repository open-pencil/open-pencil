import { describe, expect, test } from 'bun:test'
import { join } from 'node:path'

import { readHTMLDocument } from '@open-pencil/core/io/formats/html/import'
import { sceneGraphFromStyledHTML } from '@open-pencil/core/io/formats/html/layers'
import type {
  DesignElement,
  DesignLayout,
  DesignNode,
  DesignStyleDeclaration
} from '@open-pencil/dom-css'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { svgDataURL } from '@open-pencil/scene-graph/images'
import { layoutSizing } from '@open-pencil/scene-graph/layout'
import { FIXTURES } from '@open-pencil/test-support/paths'

import { fontManager } from '#core/text/font/manager'

function element(
  computedStyle: DesignStyleDeclaration,
  layout: DesignLayout,
  children: DesignNode[] = []
): DesignElement {
  return { type: 'element', tagName: 'div', attrs: {}, children, computedStyle, layout }
}

const rect = (x: number, y: number, width: number, height: number) => ({ x, y, width, height })
const box = (width: number, height: number) => ({ width: `${width}px`, height: `${height}px` })

describe('laying out HTML from its captured layout', () => {
  test('places a layout auto layout cannot express where the page had it', async () => {
    // A two-column grid: the importer stacks its children, the page puts them side by side.
    const grid = element({ display: 'grid', ...box(400, 100) }, { box: rect(0, 0, 400, 100) }, [
      element(box(180, 100), { box: rect(0, 0, 180, 100) }),
      element(box(200, 100), { box: rect(200, 0, 200, 100) })
    ])
    const graph = await sceneGraphFromStyledHTML({ type: 'document', children: [grid] })
    const gridLayer = graph.getChildren(graph.getPages()[0].id)[0]
    const [first, second] = graph.getChildren(gridLayer.id)

    expect(gridLayer).toMatchObject({ layoutMode: 'NONE', width: 400, height: 100 })
    expect(first).toMatchObject({ x: 0, y: 0, width: 180, height: 100 })
    expect(second).toMatchObject({ x: 200, y: 0, width: 200, height: 100 })
  })

  test('keeps auto layout where it lands the children where the page did', async () => {
    const row = element(
      {
        display: 'flex',
        'column-gap': '20px',
        gap: '20px',
        'padding-left': '10px',
        ...box(300, 50)
      },
      { box: rect(0, 0, 310, 50) },
      [
        element(box(40, 50), { box: rect(10, 0, 40, 50) }),
        element(box(60, 50), { box: rect(70, 0, 60, 50) })
      ]
    )
    const graph = await sceneGraphFromStyledHTML({ type: 'document', children: [row] })
    const rowLayer = graph.getChildren(graph.getPages()[0].id)[0]
    const [first, second] = graph.getChildren(rowLayer.id)

    expect(rowLayer.layoutMode).toBe('HORIZONTAL')
    expect(rowLayer.itemSpacing).toBe(20)
    expect(first).toMatchObject({ x: 10, width: 40 })
    expect(second).toMatchObject({ x: 70, width: 60 })
  })

  test('fixes the size of a child auto layout sizes otherwise, keeping its parent auto layout', async () => {
    // Boxes left to layout that it hugs to nothing, though the page gave them a size: fixing
    // their sizes lands them where the page did, so the column keeps stacking them.
    const auto = { width: 'auto', height: 'auto' }
    const column = element(
      { display: 'block', width: '200px', height: 'auto' },
      { box: rect(0, 0, 200, 100) },
      [
        element({ display: 'block', ...auto }, { box: rect(0, 0, 200, 40) }),
        element({ display: 'block', ...auto }, { box: rect(0, 40, 200, 60) })
      ]
    )
    const graph = await sceneGraphFromStyledHTML({ type: 'document', children: [column] })
    const columnLayer = graph.getChildren(graph.getPages()[0].id)[0]
    const [first, second] = graph.getChildren(columnLayer.id)

    expect(columnLayer.layoutMode).toBe('VERTICAL')
    expect(first).toMatchObject({ y: 0, height: 40 })
    expect(second).toMatchObject({ y: 40, height: 60 })
  })

  test('lays out again after correcting a fixed size, so its siblings follow and auto layout stays', async () => {
    // The page sized the first box 30px though its style says 20px, as a min-height would.
    const column = element(
      { display: 'block', width: '200px', height: '70px' },
      { box: rect(0, 0, 200, 70) },
      [
        element({ display: 'block', width: '200px', height: '20px' }, { box: rect(0, 0, 200, 30) }),
        element({ display: 'block', width: '200px', height: '40px' }, { box: rect(0, 30, 200, 40) })
      ]
    )
    const graph = await sceneGraphFromStyledHTML({ type: 'document', children: [column] })
    const columnLayer = graph.getChildren(graph.getPages()[0].id)[0]
    const [first, second] = graph.getChildren(columnLayer.id)

    expect(columnLayer.layoutMode).toBe('VERTICAL')
    expect(first).toMatchObject({ y: 0, height: 30 })
    expect(second).toMatchObject({ y: 30, height: 40 })
  })

  test('sets the text of an inline element on its line, sized to its words', async () => {
    // A flex item of inline text: its words are on its one fragment.
    const span: DesignElement = {
      type: 'element',
      tagName: 'span',
      attrs: {},
      children: [{ type: 'text', text: 'Vue.js' }],
      computedStyle: { display: 'inline', width: 'auto', height: 'auto', 'font-size': '16px' },
      layout: { box: rect(10, 8, 47, 24), fragments: [rect(10, 8, 47, 24)] }
    }
    const nav = element(
      { display: 'flex', width: '300px', height: '40px' },
      { box: rect(0, 0, 300, 40) },
      [span]
    )
    const graph = await sceneGraphFromStyledHTML({ type: 'document', children: [nav] })
    const navLayer = graph.getChildren(graph.getPages()[0].id)[0]
    const [text] = graph.getChildren(navLayer.id)

    expect(text).toMatchObject({ type: 'TEXT', textAutoResize: 'WIDTH_AND_HEIGHT', y: 8 })
    expect(text.width).toBeGreaterThan(0)
  })

  test('a single line hugs its words in a column that stretches its children', async () => {
    const label: DesignElement = {
      type: 'element',
      tagName: 'span',
      attrs: {},
      children: [{ type: 'text', text: 'Docs' }],
      computedStyle: { display: 'inline', width: 'auto', height: 'auto', 'font-size': '16px' },
      layout: { box: rect(0, 0, 36, 24), fragments: [rect(0, 0, 36, 24)] }
    }
    // A flex column without align-items stretches its children across.
    const column = element(
      { display: 'flex', 'flex-direction': 'column', width: '300px', height: 'auto' },
      { box: rect(0, 0, 300, 24) },
      [label]
    )
    const graph = await sceneGraphFromStyledHTML({ type: 'document', children: [column] })
    const columnLayer = graph.getChildren(graph.getPages()[0].id)[0]
    const [text] = graph.getChildren(columnLayer.id)

    expect(text.type).toBe('TEXT')
    expect(layoutSizing(graph, text, 'HORIZONTAL')).toBe('HUG')
    expect(text.width).toBeLessThan(300)
  })

  test('puts top-level elements where the page stacked them', async () => {
    const graph = await sceneGraphFromStyledHTML({
      type: 'document',
      children: [
        element(box(1440, 64), { box: rect(0, 0, 1440, 64) }),
        element(box(1440, 300), { box: rect(0, 96, 1440, 300) })
      ]
    })
    const [header, main] = graph.getChildren(graph.getPages()[0].id)

    expect(header).toMatchObject({ x: 0, y: 0, width: 1440, height: 64 })
    expect(main).toMatchObject({ x: 0, y: 96, width: 1440, height: 300 })
  })

  test('keeps text the page set on one line on one line', async () => {
    const label = element(
      { 'padding-left': '12px', ...box(60, 20) },
      { box: rect(0, 0, 72, 20), lines: [rect(12, 2, 40, 16)] },
      [{ type: 'text', text: 'Docs' }]
    )
    const graph = await sceneGraphFromStyledHTML({ type: 'document', children: [label] })
    const labelLayer = graph.getChildren(graph.getPages()[0].id)[0]
    const text = graph.getChildren(labelLayer.id)[0]

    // It sizes to its words, so a fallback font wider than the page's does not wrap it.
    expect(text).toMatchObject({ type: 'TEXT', textAutoResize: 'WIDTH_AND_HEIGHT' })
  })

  test('centers a line its block centers, keeping auto layout', async () => {
    const label = element(
      { 'text-align': 'center', ...box(300, 20) },
      { box: rect(0, 0, 300, 20), lines: [rect(130, 0, 40, 20)] },
      [{ type: 'text', text: 'Docs' }]
    )
    const graph = await sceneGraphFromStyledHTML({ type: 'document', children: [label] })
    const labelLayer = graph.getChildren(graph.getPages()[0].id)[0]
    const text = graph.getChildren(labelLayer.id)[0]

    expect(labelLayer).toMatchObject({ layoutMode: 'VERTICAL', counterAxisAlign: 'CENTER' })
    expect(text.x + text.width / 2).toBeCloseTo(150)
  })

  test('keeps auto layout for a line that starts where its words did', async () => {
    const label = element(box(300, 20), { box: rect(0, 0, 300, 20), lines: [rect(0, 0, 40, 20)] }, [
      { type: 'text', text: 'Docs' }
    ])
    const graph = await sceneGraphFromStyledHTML({ type: 'document', children: [label] })
    const labelLayer = graph.getChildren(graph.getPages()[0].id)[0]

    expect(labelLayer.layoutMode).toBe('VERTICAL')
  })

  test('sets each run of text around an inline box on the line the page set it on', async () => {
    const { graph } = await readHTMLDocument(
      `<style>body { margin: 0; width: 1000px; font: 40px/48px Inter }</style>
      <h1>Bun is a <span style="display: inline-block">fast</span> JavaScript<br>all-in-one toolkit</h1>`
    )
    const heading = graph.getChildren(graph.getPages()[0].id)[0]
    const [before, fast, after, next, ...rest] = graph.getChildren(heading.id)

    // The line break makes no layer; the run after it is on the next line, at its start.
    expect(rest).toEqual([])
    expect([before, after, next].map((text) => text?.text)).toEqual([
      'Bun is a',
      'JavaScript',
      'all-in-one toolkit'
    ])
    expect(after?.y).toBe(before?.y)
    expect(after?.x).toBeGreaterThan((fast?.x ?? 0) + (fast?.width ?? 0) - 1)
    expect(next).toMatchObject({ x: 0, y: 48 })
  })

  test('gives a run that starts after an inline box and wraps its first line apart', async () => {
    const { graph } = await readHTMLDocument(
      `<style>body { margin: 0; width: 300px; font: 16px/20px Inter }</style>
      <p>Swap <code style="display: inline-block; padding: 0 4px">npm run dev</code> for text that wraps onto the next line and on.</p>`
    )
    const paragraph = graph.getChildren(graph.getPages()[0].id)[0]
    const [, code, first, rest] = graph.getChildren(paragraph.id)

    // A text layer cannot start partway along its first line, so that line is a layer of its own.
    expect(first?.x).toBeGreaterThan((code?.x ?? 0) + (code?.width ?? 0) - 1)
    expect(rest?.x).toBe(0)
    expect(rest?.y).toBeGreaterThanOrEqual((first?.y ?? 0) + 20)
    expect(`${first?.text} ${rest?.text}`).toBe('for text that wraps onto the next line and on.')
  })
})

describe('alignment the HTML engine computes', () => {
  test('aligns flex items at the start and the end the page names, without stretching them', async () => {
    // The engine reports `flex-start` and `flex-end` as the `flow-start` and `flow-end` they compute to.
    const { graph } = await readHTMLDocument(
      `<div style="display:flex;width:300px;height:100px;align-items:flex-start;justify-content:flex-end">
        <div style="width:40px;height:20px;background:red"></div>
      </div>`
    )
    const [row] = graph.getChildren(graph.getPages()[0].id)
    const [item] = graph.getChildren(row.id)
    expect(row).toMatchObject({ primaryAxisAlign: 'MAX', counterAxisAlign: 'MIN' })
    expect(item).toMatchObject({ x: 260, y: 0, height: 20 })
  })

  test('keeps an item sized to its content from stretching across a column', async () => {
    const { graph } = await readHTMLDocument(
      `<div style="display:flex;flex-direction:column;width:300px">
        <div style="display:flex;width:fit-content;gap:4px">
          <div style="width:40px;height:20px;background:red"></div>
          <div style="width:40px;height:20px;background:blue"></div>
        </div>
      </div>`
    )
    const [column] = graph.getChildren(graph.getPages()[0].id)
    const [row] = graph.getChildren(column.id)
    expect(column.layoutMode).toBe('VERTICAL')
    expect(row).toMatchObject({ layoutMode: 'HORIZONTAL', width: 84 })
    expect(graph.getChildren(row.id).map(({ x }) => x)).toEqual([0, 44])
  })
  test('keeps an item sized to its content its width where it asks to stretch', async () => {
    const { graph } = await readHTMLDocument(
      `<div style="display:flex;flex-direction:column;width:300px">
        <div style="display:flex;width:fit-content;align-self:stretch">
          <div style="width:40px;height:20px;background:red"></div>
        </div>
      </div>`
    )
    const [column] = graph.getChildren(graph.getPages()[0].id)
    const [row] = graph.getChildren(column.id)
    expect(row).toMatchObject({ layoutAlignSelf: 'MIN', width: 40 })
  })
})

describe('boxes sized to their content', () => {
  const BUTTON =
    '<button style="display:inline-flex;align-items:center;height:32px;padding:0 10px;border:1px solid #ddd">Button</button>'

  /** Each axis's sizing, as `HUG/FIXED`. */
  const sizing = (graph: SceneGraph, node: SceneNode) =>
    `${layoutSizing(graph, node, 'HORIZONTAL')}/${layoutSizing(graph, node, 'VERTICAL')}`

  function buttonOf(graph: SceneGraph): SceneNode {
    const button = [...graph.getAllNodes()].find((node) => node.name === 'button')
    if (!button) throw new Error('No button layer')
    return button
  }

  test('hug their label across though the editor’s font sets it a pixel wider than the page’s', async () => {
    for (const html of [BUTTON, `<div style="display:flex;gap:8px">${BUTTON}${BUTTON}</div>`]) {
      const { graph } = await readHTMLDocument(html)
      const button = buttonOf(graph)
      const [label] = graph.getChildren(button.id)
      // Its authored height stays fixed; its width follows the label and its padding.
      expect(sizing(graph, button)).toBe('HUG/FIXED')
      expect(button.width).toBe(label.width + 22)
    }
  })

  test('keep hugging where their parent places its children at their captured boxes', async () => {
    // Gaps of 8px and 24px, which no one spacing reproduces.
    const { graph } = await readHTMLDocument(
      `<div style="display:flex;gap:8px">${BUTTON}${BUTTON}<span style="margin-left:16px">${BUTTON}</span></div>`
    )
    const button = buttonOf(graph)
    expect(graph.getNode(button.parentId ?? '')?.layoutMode).toBe('NONE')
    expect(sizing(graph, button)).toBe('HUG/FIXED')
  })

  test('keep auto layout around a box out of the flow, placing it where the page did', async () => {
    const { graph } = await readHTMLDocument(
      `<div style="position:relative;display:inline-flex">${BUTTON}
        <div style="position:absolute;left:0;top:100%;margin-top:8px;width:200px;height:40px;background:#eee"></div>
      </div>`
    )
    const button = buttonOf(graph)
    const root = graph.getNode(button.parentId ?? '')
    if (!root) throw new Error('No root layer')
    const [, content] = graph.getChildren(root.id)
    expect(root.layoutMode).toBe('HORIZONTAL')
    expect(sizing(graph, root)).toBe('HUG/HUG')
    expect(content).toMatchObject({ layoutPositioning: 'ABSOLUTE', x: 0, y: 42, width: 200 })
  })
})

describe('lists', () => {
  test('read a task list as a checklist, each item ticked as its checkbox is', async () => {
    const { graph } = await readHTMLDocument(
      '<ul style="width:200px"><li><input type="checkbox"> Pay</li><li><input type="checkbox" checked> Ship</li></ul>'
    )
    const [frame] = graph.getChildren(graph.getPages()[0].id)
    const [list] = graph.getChildren(frame.id)
    expect(list.text).toBe('Pay\nShip')
    expect(list.textParagraphs).toEqual([
      { listType: 'CHECKLIST', indentation: 1 },
      { listType: 'CHECKLIST', indentation: 1, checked: true }
    ])
  })

  test('keep a task item with a checkbox and no words', async () => {
    const { graph } = await readHTMLDocument(
      '<ul style="width:200px"><li><input type="checkbox" checked></li><li><input type="checkbox"> Ship</li></ul>'
    )
    const [frame] = graph.getChildren(graph.getPages()[0].id)
    const [list] = graph.getChildren(frame.id)
    expect(list.textParagraphs).toEqual([
      { listType: 'CHECKLIST', indentation: 1, checked: true },
      { listType: 'CHECKLIST', indentation: 1 }
    ])
  })

  test('hang the markers of a list in the padding it keeps, unless they sit inside its lines', async () => {
    const list = (position: string) =>
      `<ul style="width:200px;list-style-position:${position}"><li>One</li><li>Two</li></ul>`
    const { graph } = await readHTMLDocument(list('outside') + list('inside'))
    const [outside, inside] = graph
      .getChildren(graph.getPages()[0].id)
      .map((frame) => graph.getChildren(frame.id)[0])
    expect(outside.textParagraphs.map(({ listType }) => listType)).toEqual([
      'UNORDERED',
      'UNORDERED'
    ])
    expect([outside.hangingList, inside.hangingList]).toEqual([true, false])
  })
})

describe('fonts of HTML styled in a browser', () => {
  test('sets text in the first family of its list there is a font for', async () => {
    const family = 'OpenPencil Stack Test'
    const font = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')).arrayBuffer()
    await fontManager.markLoaded(family, 'Regular', font)
    // A browser on a system with neither of the first two falls through to the third.
    const paragraph = element(
      { 'font-family': `"Helvetica Neue", "No Such Family", "${family}", sans-serif` },
      { box: rect(0, 0, 200, 20) },
      [{ type: 'text', text: 'Hosted directly from your repository' }]
    )
    const graph = await sceneGraphFromStyledHTML({ type: 'document', children: [paragraph] })
    const text = graph
      .flattenTree(graph.getPages()[0].id)
      .find(({ node }) => node.type === 'TEXT')?.node

    expect(text?.fontFamily).toBe(family)
  })
})

describe('CSS mask icons', () => {
  test('draws the SVG an element is masked with, its shapes in the element’s background', async () => {
    const icon =
      "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path fill='black' d='M0 0h24v24H0z'/><path fill='none' stroke='black' d='M2 2h20'/></svg>"
    const masked = element(
      {
        ...box(16, 16),
        'background-color': 'rgb(255, 0, 0)',
        'mask-image': `url("${svgDataURL(icon)}")`
      },
      { box: rect(0, 0, 16, 16) }
    )
    const graph = await sceneGraphFromStyledHTML({ type: 'document', children: [masked] })
    const frame = graph.getChildren(graph.getPages()[0].id)[0]
    const shapes = graph
      .flattenTree(frame.id)
      .flatMap(({ node }) => (node.id === frame.id ? [] : [node]))
    const paints = shapes.flatMap((shape) => [...shape.fills, ...shape.strokes])

    // The background shows through the shapes, not across the box.
    expect(frame).toMatchObject({ width: 16, height: 16, fills: [] })
    expect(paints.length).toBeGreaterThan(0)
    expect(paints.every((paint) => paint.color?.r === 1 && paint.color.g === 0)).toBe(true)
  })

  test('keeps a stroked mask icon a line, its root filling nothing', async () => {
    const icon =
      "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none'><path stroke='black' d='M2 2h20v20H2z'/></svg>"
    const masked = element(
      {
        ...box(16, 16),
        'background-color': 'rgb(255, 0, 0)',
        'mask-image': `url("${svgDataURL(icon)}")`
      },
      { box: rect(0, 0, 16, 16) }
    )
    const graph = await sceneGraphFromStyledHTML({ type: 'document', children: [masked] })
    const frame = graph.getChildren(graph.getPages()[0].id)[0]
    const shapes = graph
      .flattenTree(frame.id)
      .flatMap(({ node }) => (node.id === frame.id ? [] : [node]))

    expect(shapes.some((shape) => shape.strokes.length > 0)).toBe(true)
    expect(shapes.flatMap((shape) => shape.fills)).toEqual([])
  })

  test('paints a mask’s root stroke and inline paints in the element’s background', async () => {
    const icon =
      "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black'><path d='M2 2h20'/><rect x='4' y='4' width='8' height='8' style='fill: black'/></svg>"
    const masked = element(
      {
        ...box(16, 16),
        'background-color': 'rgb(255, 0, 0)',
        'mask-image': `url("${svgDataURL(icon)}")`
      },
      { box: rect(0, 0, 16, 16) }
    )
    const graph = await sceneGraphFromStyledHTML({ type: 'document', children: [masked] })
    const frame = graph.getChildren(graph.getPages()[0].id)[0]
    const paints = graph
      .flattenTree(frame.id)
      .flatMap(({ node }) => (node.id === frame.id ? [] : [...node.fills, ...node.strokes]))

    expect(paints.length).toBeGreaterThan(0)
    expect(paints.every((paint) => paint.color?.r === 1 && paint.color.g === 0)).toBe(true)
  })

  test('paints a mask’s shapes in the element’s background over what its stylesheet gives them', async () => {
    const icon =
      "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><style>rect { fill: #0000FF !important } .line { stroke: #0000FF }</style><rect width='8' height='8'/><path class='line' fill='none' d='M2 20h20'/></svg>"
    const masked = element(
      {
        ...box(16, 16),
        'background-color': 'rgb(255, 0, 0)',
        'mask-image': `url("${svgDataURL(icon)}")`
      },
      { box: rect(0, 0, 16, 16) }
    )
    const graph = await sceneGraphFromStyledHTML({ type: 'document', children: [masked] })
    const frame = graph.getChildren(graph.getPages()[0].id)[0]
    const paints = graph
      .flattenTree(frame.id)
      .flatMap(({ node }) => (node.id === frame.id ? [] : [...node.fills, ...node.strokes]))

    expect(paints.length).toBeGreaterThan(1)
    expect(paints.every((paint) => paint.color?.r === 1 && paint.color.b === 0)).toBe(true)
  })

  test('keeps a shape the mask hides hidden, and a half-covered one half covered', async () => {
    const icon =
      "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><rect width='24' height='24' fill='transparent'/><rect width='8' height='8' style='fill: rgba(0, 0, 0, 0.5)'/></svg>"
    const masked = element(
      {
        ...box(16, 16),
        'background-color': 'rgb(255, 0, 0)',
        'mask-image': `url("${svgDataURL(icon)}")`
      },
      { box: rect(0, 0, 16, 16) }
    )
    const graph = await sceneGraphFromStyledHTML({ type: 'document', children: [masked] })
    const frame = graph.getChildren(graph.getPages()[0].id)[0]
    const fills = graph
      .flattenTree(frame.id)
      .flatMap(({ node }) => (node.id === frame.id ? [] : node.fills))
      .filter((fill) => fill.visible && (fill.color?.a ?? 1) * fill.opacity > 0)

    // Only the half-covered square shows, in the background color at half strength.
    expect(fills).toHaveLength(1)
    expect(fills[0]?.color).toMatchObject({ r: 1, g: 0, b: 0 })
    expect((fills[0]?.color?.a ?? 1) * (fills[0]?.opacity ?? 1)).toBeCloseTo(0.5)
  })

  test('keeps the content of an element masked over it', async () => {
    const icon =
      "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 4 4'><rect width='4' height='4'/></svg>"
    const masked = element(
      { ...box(80, 20), 'mask-image': `url("${svgDataURL(icon)}")` },
      { box: rect(0, 0, 80, 20) },
      [{ type: 'text', text: 'Masked label' }]
    )
    const graph = await sceneGraphFromStyledHTML({ type: 'document', children: [masked] })
    const texts = graph
      .flattenTree(graph.getPages()[0].id)
      .flatMap(({ node }) => (node.type === 'TEXT' ? [node.text] : []))

    expect(texts).toEqual(['Masked label'])
  })

  test('draws a mask icon its matcher names at its box size, in the element’s background', async () => {
    const icon =
      "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path fill='none' stroke='black' stroke-width='2' d='M2 2h20v20H2z'/></svg>"
    const masked = element(
      {
        ...box(16, 16),
        'background-color': 'rgb(255, 0, 0)',
        color: 'rgb(0, 0, 255)',
        'mask-image': `url("${svgDataURL(icon)}")`
      },
      { box: rect(0, 0, 16, 16) }
    )
    const graph = await sceneGraphFromStyledHTML(
      { type: 'document', children: [masked] },
      { matchIcon: async (svgs) => svgs.map(() => 'lucide:square') }
    )
    const frame = graph.getChildren(graph.getPages()[0].id)[0]
    const vectors = graph
      .flattenTree(frame.id)
      .flatMap(({ node }) => (node.type === 'VECTOR' ? [node] : []))
    const bounds = vectors.map((vector) => {
      const at = graph.getAbsolutePosition(vector.id)
      return { left: at.x, right: at.x + vector.width }
    })
    const paints = vectors.flatMap((vector) => [...vector.fills, ...vector.strokes])

    // The 24-unit icon scales into the 16px box, in red, the background, not the blue text.
    expect(vectors.length).toBeGreaterThan(0)
    expect(bounds.every(({ left, right }) => left >= -1 && right <= 17)).toBe(true)
    expect(paints.every((paint) => paint.color?.r === 1 && paint.color.b === 0)).toBe(true)
  })

  test('draws a mask the page loads from its address as it draws one in a data URL', async () => {
    const icon =
      "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 10'><path fill='black' d='M0 0h20v10H0z'/></svg>"
    const { graph } = await readHTMLDocument(
      `<i style="display: block; width: 40px; height: 20px; background: #f00; mask: url(logo.svg) no-repeat center / contain"></i>`,
      { readAsset: async (path) => (path === 'logo.svg' ? new TextEncoder().encode(icon) : null) }
    )
    const frame = graph.getChildren(graph.getPages()[0].id)[0]
    const [shape] = graph.getChildren(frame.id)

    expect(frame.fills).toEqual([])
    expect(shape).toMatchObject({ type: 'VECTOR', width: 40, height: 20 })
    expect(shape?.fills[0]?.color).toMatchObject({ r: 1, g: 0, b: 0 })
  })

  test('masks a box with a raster image’s alpha, where its size and position put it', async () => {
    const png = await Bun.file(join(FIXTURES, 'absolute-constraint-figma.png')).bytes()
    const { graph } = await readHTMLDocument(
      `<i style="display: block; width: 40px; height: 20px; background: #f00; mask: url(logo.png) no-repeat center / contain"><b style="display: block; height: 10px"></b></i>`,
      { readAsset: async (path) => (path === 'logo.png' ? png : null) }
    )
    const frame = graph.getChildren(graph.getPages()[0].id)[0]
    const [mask, background, content] = graph.getChildren(frame.id)

    // The 200 by 120 image fits the box's height, centered; under the background and the content,
    // which it masks.
    expect(mask).toMatchObject({ name: 'mask', isMask: true, maskType: 'ALPHA', height: 20 })
    expect(mask?.width).toBeCloseTo(100 / 3)
    expect(mask?.x).toBeCloseTo(20 - 50 / 3)
    expect(mask?.fills[0]).toMatchObject({ type: 'IMAGE', imageScaleMode: 'CROP' })
    expect(background).toMatchObject({ name: 'background', width: 40, height: 20 })
    expect(background?.fills[0]?.color).toMatchObject({ r: 1, g: 0, b: 0 })
    expect(content?.name).toBe('b')
    expect(frame.fills).toEqual([])
  })
})
