import { describe, expect, it } from 'bun:test'

import { capturedTextBox } from '#dom-css/import/placement'
import {
  applyCSSTransforms,
  designDocumentToLayers,
  placeLayersFromLayout
} from '#dom-css/import/scene-graph'
import type {
  DesignElement,
  DesignLayout,
  DesignNode,
  DesignStyleDeclaration
} from '#dom-css/types'

import { readCodeSource } from '@open-pencil/scene-graph/code-components'
import { rect } from '@open-pencil/test-support/geometry'

function element(
  tagName: string,
  computedStyle: DesignStyleDeclaration,
  layout: DesignLayout,
  children: DesignNode[] = []
): DesignElement {
  return { type: 'element', tagName, attrs: {}, children, computedStyle, layout }
}

describe('captured layout in the projection', () => {
  it('records each layer’s captured box and places top-level layers at theirs', () => {
    const header = element('header', { height: '64px' }, { box: rect(0, 0, 1440, 64) })
    const main = element('main', { height: '400px' }, { box: rect(0, 64, 1440, 400) })
    const { graph, boxes } = designDocumentToLayers({ type: 'document', children: [header, main] })
    const [headerLayer, mainLayer] = graph.getChildren(graph.getPages()[0].id)

    expect(boxes.get(headerLayer.id)?.box).toEqual(rect(0, 0, 1440, 64))
    expect(mainLayer).toMatchObject({ x: 0, y: 64, width: 1440, height: 400 })
  })

  it('gives text in a box the box’s content box across, its lines down, and their count', () => {
    const lines = [rect(16, 16, 200, 20), rect(16, 36, 120, 20)]
    const card = element(
      'div',
      { 'padding-top': '16px', 'padding-left': '16px', 'background-color': 'rgb(255, 255, 255)' },
      { box: rect(0, 0, 240, 72), lines },
      [
        { type: 'text', text: 'Two lines of ' },
        element('b', {}, { box: rect(16, 36, 40, 20) }, [{ type: 'text', text: 'text' }])
      ]
    )
    const { graph, boxes } = designDocumentToLayers({ type: 'document', children: [card] })
    const cardLayer = graph.getChildren(graph.getPages()[0].id)[0]
    const text = graph.getChildren(cardLayer.id)[0]

    expect(text.type).toBe('TEXT')
    // Across, the 240px box less its 16px left padding; down, the two lines; the words span them.
    expect(boxes.get(text.id)).toEqual({
      box: rect(16, 16, 224, 40),
      lines: 2,
      extent: rect(16, 16, 200, 40)
    })
  })

  it('gives wrapping text the room its widest line takes as the editor measures it', () => {
    // The engine rounds the 311.43px line's box to 311px, and the editor sizes the line to 312px,
    // which wraps in a box of 311.
    const lines = [rect(0, 0, 311.43, 16), rect(0, 16, 120, 16)]
    const description = element('p', {}, { box: rect(0, 0, 311, 32), lines }, [
      { type: 'text', text: 'Files that use it get the update the next time they open. Soon.' }
    ])
    const balanced = element(
      'p',
      { 'text-wrap-style': 'balance' },
      { box: rect(0, 40, 400, 32), lines: [rect(40, 40, 311.43, 16), rect(60, 56, 271, 16)] },
      [{ type: 'text', text: 'A heading the browser balances onto two lines' }]
    )
    // A line that reaches well past its box, as with a wrapped line's trailing space, is no
    // rounding: the box stays as the page has it.
    const overrun = element(
      'p',
      {},
      { box: rect(0, 80, 384, 32), lines: [rect(0, 80, 387.6, 16), rect(0, 96, 200, 16)] },
      [{ type: 'text', text: 'You have not created any projects yet. Get started now.' }]
    )
    // The editor measures from where the text starts, between pixels or not.
    const shifted = element(
      'p',
      {},
      {
        box: rect(0.6, 120, 311, 32),
        lines: [rect(0.6, 120, 311.43, 16), rect(0.6, 136, 120, 16)]
      },
      [{ type: 'text', text: 'Files that use it get the update the next time they open. Soon.' }]
    )
    const { graph, boxes } = designDocumentToLayers({
      type: 'document',
      children: [description, balanced, overrun, shifted]
    })
    const [wrapped, narrowed, kept, moved] = graph.getChildren(graph.getPages()[0].id)

    expect(boxes.get(wrapped.id)?.box.width).toBe(312)
    expect(boxes.get(moved.id)?.box.width).toBe(312)
    expect(boxes.get(narrowed.id)?.box).toMatchObject({ x: 40, width: 312 })
    expect(boxes.get(kept.id)?.box.width).toBe(384)
  })

  it('leaves the lines of a block taken out of the flow out of the text it sits in', () => {
    const inFlow = element('p', {}, { box: rect(0, 0, 300, 16), lines: [rect(0, 0, 10, 16)] })
    const outOfFlow = element(
      'p',
      { position: 'absolute' },
      { box: rect(1000, 0, 300, 16), lines: [rect(1000, 0, 10, 16)] }
    )
    const block = element('div', { 'text-wrap-style': 'balance' }, { box: rect(0, 0, 300, 16) }, [
      inFlow,
      outOfFlow
    ])

    expect(capturedTextBox(block)).toMatchObject({ lines: 1, extent: rect(0, 0, 10, 16) })
  })

  it('moves a balanced heading’s narrower text layer by its element’s width', () => {
    // A 400px heading at x 100, centered on x 100 by `translate: -50%`, with lines 300px wide.
    const lines = [rect(150, 0, 300, 40), rect(170, 40, 260, 40)]
    const heading = element(
      'h1',
      { 'text-wrap-style': 'balance', 'text-align': 'center', translate: '-50%' },
      { box: rect(100, 0, 400, 80), lines },
      [{ type: 'text', text: 'A heading the browser balances' }]
    )
    const { graph, boxes, transforms } = designDocumentToLayers({
      type: 'document',
      children: [heading]
    })
    const text = graph.getChildren(graph.getPages()[0].id)[0]
    placeLayersFromLayout(graph, boxes)
    applyCSSTransforms(graph, transforms)

    expect(text).toMatchObject({ type: 'TEXT', width: 300 })
    expect(text.x).toBe(150 - 200)
  })

  it('widens a balanced heading the editor’s font wraps onto a line more than the page did', () => {
    const lines = [rect(0, 0, 300, 40), rect(0, 40, 260, 40)]
    const heading = element(
      'h1',
      { 'text-wrap-style': 'balance' },
      { box: rect(0, 0, 400, 80), lines },
      [{ type: 'text', text: 'A heading the browser balances' }]
    )
    const { graph, boxes } = designDocumentToLayers({ type: 'document', children: [heading] })
    const text = graph.getChildren(graph.getPages()[0].id)[0]
    placeLayersFromLayout(graph, boxes)
    expect(text.width).toBe(300)

    // Two lines measured within a line of the page's keep the narrowed width; three take the room
    // the page had across.
    graph.updateNode(text.id, { height: 90 })
    placeLayersFromLayout(graph, boxes)
    expect(text.width).toBe(300)
    graph.updateNode(text.id, { height: 120 })
    placeLayersFromLayout(graph, boxes)
    expect(text.width).toBe(400)
  })

  it('moves a widened heading to where its room starts', () => {
    // Centered lines from x 150 in a 400px heading at x 100.
    const lines = [rect(150, 0, 300, 40), rect(170, 40, 260, 40)]
    const heading = element(
      'h1',
      { 'text-wrap-style': 'balance', 'text-align': 'center' },
      { box: rect(100, 0, 400, 80), lines },
      [{ type: 'text', text: 'A heading the browser balances' }]
    )
    const { graph, boxes } = designDocumentToLayers({ type: 'document', children: [heading] })
    const text = graph.getChildren(graph.getPages()[0].id)[0]
    placeLayersFromLayout(graph, boxes)
    graph.updateNode(text.id, { height: 120 })
    placeLayersFromLayout(graph, boxes)

    expect(text).toMatchObject({ x: 100, width: 400 })
  })

  it('turns a single right-aligned line about its element’s center, from where its words start', () => {
    // Words 400 to 500 at the right of a 400px element at x 100: a half turn takes them to 100 to 200.
    const label = element(
      'p',
      { 'text-align': 'right', rotate: '180deg' },
      { box: rect(100, 0, 400, 20), lines: [rect(400, 0, 100, 20)] },
      [{ type: 'text', text: 'Total' }]
    )
    const { graph, boxes, transforms } = designDocumentToLayers({
      type: 'document',
      children: [label]
    })
    const text = graph.getChildren(graph.getPages()[0].id)[0]
    placeLayersFromLayout(graph, boxes)
    applyCSSTransforms(graph, transforms)

    // The line's width follows the editor's font, so its right edge is where the words end.
    expect(text.x + text.width).toBeCloseTo(200)
  })

  it('gives text that is a flex item of its own the box of its container’s lines', () => {
    // An icon and a run of text in a flex row: the text is an anonymous item, wrapped beside it.
    const lines = [rect(24, 0, 189, 21), rect(24, 21, 170, 21), rect(24, 42, 60, 21)]
    const hint = element(
      'p',
      { display: 'flex', 'column-gap': '8px', gap: '8px' },
      { box: rect(0, 0, 220, 63), lines },
      [
        element('svg', { width: '16px', height: '16px' }, { box: rect(0, 0, 16, 16) }),
        { type: 'text', text: 'This is the app’s own tour, a real .fig file. Open a chapter.' }
      ]
    )
    const { graph, boxes } = designDocumentToLayers({ type: 'document', children: [hint] })
    const row = graph.getChildren(graph.getPages()[0].id)[0]
    const text = graph.getChildren(row.id).find((layer) => layer.type === 'TEXT')

    expect(text && boxes.get(text.id)).toEqual({
      box: rect(24, 0, 189, 63),
      lines: 3,
      extent: rect(24, 0, 189, 63)
    })
  })

  it('gives text beside a box out of the flow the box of its lines', () => {
    // A product name in a link whose overlay stretches over the whole card it is in.
    const link = element(
      'a',
      { display: 'block', width: '64.3px', 'white-space': 'normal' },
      { box: rect(178, 622, 64.3, 24), lines: [rect(178, 622, 64.29, 24)] },
      [
        element(
          'span',
          { display: 'block', position: 'absolute', top: '0px', left: '0px' },
          { box: rect(98, 606, 932, 110) }
        ),
        { type: 'text', text: '4. Bifura' }
      ]
    )
    const { graph, boxes } = designDocumentToLayers({ type: 'document', children: [link] })
    const linkLayer = graph.getChildren(graph.getPages()[0].id)[0]
    const text = graph.getChildren(linkLayer.id).find((layer) => layer.type === 'TEXT')

    expect(text && boxes.get(text.id)?.lines).toBe(1)
    // One line sizes to its words, so a font a little wider than the page's does not wrap it.
    expect(text?.textAutoResize).toBe('WIDTH_AND_HEIGHT')
  })

  it('records nothing when the layout was not captured', () => {
    const plain: DesignElement = {
      type: 'element',
      tagName: 'div',
      attrs: {},
      children: [],
      computedStyle: { width: '10px', height: '10px' }
    }
    const { boxes } = designDocumentToLayers({ type: 'document', children: [plain] })

    expect(boxes.size).toBe(0)
  })
  it('places the items of a grid layer that land elsewhere than the page put them', () => {
    const cellItem = (x: number) =>
      element('div', { 'background-color': 'rgb(200, 200, 200)' }, { box: rect(x, 0, 100, 40) })
    const grid = element(
      'div',
      {
        display: 'grid',
        width: '210px',
        'grid-template-columns': '100px 100px',
        'grid-template-rows': '40px',
        'column-gap': '10px'
      },
      { box: rect(0, 0, 210, 40) },
      [cellItem(0), cellItem(110)]
    )
    const { graph, boxes } = designDocumentToLayers({ type: 'document', children: [grid] })
    const [gridLayer] = graph.getChildren(graph.getPages()[0].id)
    expect(gridLayer.layoutMode).toBe('GRID')
    // Not laid out, the items still sit at the grid's origin. Sizes are corrected first, then
    // children placed, as the import repeats it.
    for (let pass = 0; pass < 4; pass++) {
      if (placeLayersFromLayout(graph, boxes) === 0) break
    }

    expect(gridLayer.layoutMode).toBe('NONE')
    expect(graph.getChildren(gridLayer.id).map((item) => item.x)).toEqual([0, 110])
  })
  it('spaces a stack as the page did when its children sit an even gap apart', () => {
    const block = (y: number) =>
      element(
        'div',
        { height: '20px', 'background-color': 'rgb(200, 200, 200)' },
        { box: rect(0, y, 100, 20) }
      )
    // 16 px between the first two, while a negative margin pulls the last over the second.
    const stack = element('div', { width: '100px' }, { box: rect(0, 0, 100, 76) }, [
      block(8),
      block(44),
      block(56)
    ])
    const { graph, boxes } = designDocumentToLayers({ type: 'document', children: [stack] })
    const [stackLayer] = graph.getChildren(graph.getPages()[0].id)
    expect(stackLayer.layoutMode).toBe('VERTICAL')
    for (let pass = 0; pass < 4; pass++) {
      if (placeLayersFromLayout(graph, boxes) === 0) break
    }

    // The gaps are 16 and -8, uneven, so the children are placed.
    expect(stackLayer.layoutMode).toBe('NONE')
  })

  it('keeps a stack whose children margins space evenly, with that spacing and padding', () => {
    const block = (y: number) =>
      element(
        'div',
        { height: '20px', 'background-color': 'rgb(200, 200, 200)' },
        { box: rect(0, y, 100, 20) }
      )
    const stack = element('div', { width: '100px' }, { box: rect(0, 0, 100, 96) }, [
      block(8),
      block(44),
      block(80)
    ])
    const { graph, boxes } = designDocumentToLayers({ type: 'document', children: [stack] })
    const [stackLayer] = graph.getChildren(graph.getPages()[0].id)
    placeLayersFromLayout(graph, boxes)

    expect(stackLayer).toMatchObject({ layoutMode: 'VERTICAL', itemSpacing: 16, paddingTop: 8 })
  })
})

describe('where an element is written', () => {
  it("stays on the layer of an element that says its place in a component's source", () => {
    const stamped: DesignElement = {
      ...element('div', { height: '40px' }, { box: rect(0, 0, 100, 40) }),
      attrs: { 'data-op-source': '12:5' }
    }
    const plain = element('div', { height: '40px' }, { box: rect(0, 40, 100, 40) })
    const wrong: DesignElement = { ...plain, attrs: { 'data-op-source': 'twelve' } }
    const { graph } = designDocumentToLayers({
      type: 'document',
      children: [stamped, plain, wrong]
    })
    const layers = graph.getChildren(graph.getPages()[0].id)

    expect(layers.map(readCodeSource)).toEqual([{ line: 12, column: 5 }, null, null])
  })

  it('stays on the text layer of the element that holds the text', () => {
    const text: DesignNode = { type: 'text', text: 'Save' }
    const block: DesignElement = {
      ...element('div', { display: 'block' }, { box: rect(0, 0, 100, 20) }, [text]),
      attrs: { 'data-op-source': '3:7' }
    }
    const row: DesignElement = {
      ...element('div', { display: 'flex', 'padding-top': '8px' }, { box: rect(0, 20, 100, 36) }, [
        text
      ]),
      attrs: { 'data-op-source': '4:7' }
    }
    const { graph } = designDocumentToLayers({ type: 'document', children: [block, row] })
    const layers = graph.getChildren(graph.getPages()[0].id)
    const texts = layers.flatMap((layer) =>
      graph.getChildren(layer.id).filter((child) => child.type === 'TEXT')
    )

    expect(texts.map(readCodeSource)).toEqual([
      { line: 3, column: 7 },
      { line: 4, column: 7 }
    ])
  })
})
