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
import { svgDataURL } from '@open-pencil/scene-graph/images'
import { rect } from '@open-pencil/test-support/geometry'
import { FIXTURES } from '@open-pencil/test-support/paths'

function element(
  computedStyle: DesignStyleDeclaration,
  layout: DesignLayout,
  children: DesignNode[] = []
): DesignElement {
  return { type: 'element', tagName: 'div', attrs: {}, children, computedStyle, layout }
}
const box = (width: number, height: number) => ({ width: `${width}px`, height: `${height}px` })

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

  test.each([
    ['its own', "<mask id='m'><path fill='black' d='M0 0h24v24H0z'/></mask>"],
    ['inherited', "<mask id='m'><path d='M0 0h24v24H0z'/></mask>"],
    [
      'prefixed',
      "<s:mask xmlns:s='http://www.w3.org/2000/svg' id='m'><path fill='black' d='M0 0h24v24H0z'/></s:mask>"
    ]
  ])('keeps the %s colors of a mask inside the SVG an element is masked with', async (_, mask) => {
    const icon = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'>${mask}<path mask='url(#m)' d='M0 0h24v24H0z'/></svg>`
    const masked = element(
      {
        ...box(24, 24),
        'background-color': 'rgb(255, 0, 0)',
        'mask-image': `url("${svgDataURL(icon)}")`
      },
      { box: rect(0, 0, 24, 24) }
    )
    const graph = await sceneGraphFromStyledHTML({ type: 'document', children: [masked] })
    const vectors = [...graph.getAllNodes()].filter((node) => node.type === 'VECTOR')
    expect(vectors.map(({ fills }) => fills[0]?.color)).toEqual([
      { r: 0, g: 0, b: 0, a: 1 },
      { r: 1, g: 0, b: 0, a: 1 }
    ])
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

  test('hides a box whose raster mask shows nowhere, and draws one copy of a repeated one that covers it', async () => {
    const png = await Bun.file(join(FIXTURES, 'absolute-constraint-figma.png')).bytes()
    const { graph } = await readHTMLDocument(
      `<style>body { margin: 0 } i { display: block; width: 100px; height: 100px; background: #f00 }</style>
      <i style="mask: url(logo.png) no-repeat 200px 0 / 10px 10px"></i>
      <i style="mask: url(logo.png)"></i>`,
      { readAsset: async (path) => (path === 'logo.png' ? png : null) }
    )
    const [hidden, tiled] = graph.getChildren(graph.getPages()[0].id)
    const [emptyMask] = graph.getChildren(hidden.id)
    const [tileMask] = graph.getChildren(tiled.id)

    // An alpha mask with nothing in it hides everything above it.
    expect(emptyMask).toMatchObject({ isMask: true, fills: [], width: 100, height: 100 })
    // One 200 by 120 copy covers the 100px box, so the mask repeats nothing.
    expect(tileMask?.isMask).toBe(true)
    expect(tileMask?.fills[0]).toMatchObject({ type: 'IMAGE', imageScaleMode: 'CROP' })
  })

  test('masks a box’s rounded background and its border with a raster mask', async () => {
    const png = await Bun.file(join(FIXTURES, 'absolute-constraint-figma.png')).bytes()
    const { graph } = await readHTMLDocument(
      `<i style="display: block; width: 20px; height: 20px; background: #f00; border: 2px solid #00f; border-radius: 10px; mask: url(logo.png) no-repeat"></i>`,
      { readAsset: async (path) => (path === 'logo.png' ? png : null) }
    )
    const frame = graph.getChildren(graph.getPages()[0].id)[0]
    const [, background] = graph.getChildren(frame.id)

    expect(background).toMatchObject({ name: 'background', cornerRadius: 10 })
    expect(background?.strokes[0]?.color).toMatchObject({ r: 0, g: 0, b: 1 })
    expect(frame.strokes).toEqual([])
  })

  test('draws an SVG mask where its size and position put it in the box', async () => {
    const icon =
      "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 10'><path fill='black' d='M0 0h10v10H0z'/></svg>"
    const { graph } = await readHTMLDocument(
      `<style>body { margin: 0 }</style><i style="display: block; width: 100px; height: 100px; background: #f00; mask: url(logo.svg) no-repeat 100% 100% / 20px 20px"></i>`,
      { readAsset: async (path) => (path === 'logo.svg' ? new TextEncoder().encode(icon) : null) }
    )
    const frame = graph.getChildren(graph.getPages()[0].id)[0]
    const shape = graph.flattenTree(frame.id).find(({ node }) => node.type === 'VECTOR')?.node
    if (!shape) throw new Error('No shape')

    expect(graph.getAbsolutePosition(shape.id)).toEqual({ x: 80, y: 80 })
    expect(shape).toMatchObject({ width: 20, height: 20 })
  })

  test('keeps an SVG mask’s proportions in its picture, and hides a box whose mask has no size', async () => {
    const wide =
      "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 10'><path fill='black' d='M0 0h20v10H0z'/></svg>"
    const { graph } = await readHTMLDocument(
      `<style>body { margin: 0 } i { display: block; width: 20px; height: 20px; background: #f00 }</style>
      <i style="mask: url(wide.svg) no-repeat 0 0 / 20px 20px"></i>
      <i style="mask: url(wide.svg) no-repeat 0 0 / 0px 20px"></i>`,
      { readAsset: async (path) => (path === 'wide.svg' ? new TextEncoder().encode(wide) : null) }
    )
    const [fitted, empty] = graph.getChildren(graph.getPages()[0].id)
    const shape = graph.flattenTree(fitted.id).find(({ node }) => node.type === 'VECTOR')?.node
    if (!shape) throw new Error('No shape')

    // The 2:1 picture sits in the middle of its 20px square, as SVG fits a viewBox.
    expect(graph.getAbsolutePosition(shape.id)).toEqual({ x: 0, y: 5 })
    expect(shape).toMatchObject({ width: 20, height: 10 })
    expect(graph.flattenTree(empty.id).some(({ node }) => node.type === 'VECTOR')).toBe(false)
    expect(empty.fills).toEqual([])
  })

  test('sizes an SVG mask with only a width from that width', async () => {
    const icon =
      "<svg xmlns='http://www.w3.org/2000/svg' width='200'><rect x='10' width='10' height='10'/></svg>"
    const { graph } = await readHTMLDocument(
      `<style>body { margin: 0 }</style><i style="display: block; width: 100px; height: 50px; background: #f00; mask: url(i.svg) no-repeat"></i>`,
      { readAsset: async (path) => (path === 'i.svg' ? new TextEncoder().encode(icon) : null) }
    )
    const frame = graph.getChildren(graph.getPages()[0].id)[0]
    const shape = graph.flattenTree(frame.id).find(({ node }) => node.type === 'VECTOR')?.node
    if (!shape) throw new Error('No shape')

    expect(graph.getAbsolutePosition(shape.id).x).toBe(10)
    expect(shape.width).toBe(10)
  })

  test('repeats a raster mask as a pattern in step with its first copy, within its clip box', async () => {
    const png = await Bun.file(join(FIXTURES, 'absolute-constraint-figma.png')).bytes()
    const { graph } = await readHTMLDocument(
      `<style>body { margin: 0 } i { display: block; box-sizing: border-box; width: 100px; height: 100px; padding: 10px; background: #f00 }</style>
      <i style="mask: url(logo.png) 200px 0; mask-clip: content-box"></i>`,
      { readAsset: async (path) => (path === 'logo.png' ? png : null) }
    )
    const frame = graph.getChildren(graph.getPages()[0].id)[0]
    const [mask] = graph.getChildren(frame.id)
    const [pattern] = mask ? graph.getChildren(mask.id) : []
    const [picture] = pattern ? graph.getChildren(pattern.id) : []

    // The first 200px-wide copy starts at x 200, so the copies before it start at 0, 10px left
    // of the content box; one copy spans the box down, so it repeats only across.
    expect(mask).toMatchObject({ isMask: true, x: 10, y: 10, width: 80, height: 80 })
    expect(pattern).toMatchObject({ name: 'pattern', x: -10, y: -10, width: 90, height: 120 })
    expect(pattern?.fills[0]).toMatchObject({ type: 'PATTERN', sourceNodeId: picture?.id })
    expect(picture).toMatchObject({ name: 'picture', width: 200, height: 120, x: -200 })
  })

  test('keeps a masked stacking context’s background under its negative layers', async () => {
    const png = await Bun.file(join(FIXTURES, 'absolute-constraint-figma.png')).bytes()
    const { graph } = await readHTMLDocument(
      `<style>body { margin: 0 }</style>
      <div style="position: relative; z-index: 0; width: 40px; height: 40px; background: #f00; mask: url(logo.png) no-repeat">
        <b class="under" style="position: absolute; z-index: -1; width: 10px; height: 10px"></b>
      </div>`,
      { readAsset: async (path) => (path === 'logo.png' ? png : null) }
    )
    const frame = graph.getChildren(graph.getPages()[0].id)[0]

    expect(graph.getChildren(frame.id).map((child) => child.name)).toEqual([
      'mask',
      'background',
      'under'
    ])
  })

  test('keeps the room a masked box’s border takes in its auto layout', async () => {
    const png = await Bun.file(join(FIXTURES, 'absolute-constraint-figma.png')).bytes()
    const { graph } = await readHTMLDocument(
      `<style>body { margin: 0 }</style>
      <div style="display: flex; width: 100px; border: 10px solid #00f; mask: url(logo.png) no-repeat"><b style="width: 20px; height: 20px"></b></div>`,
      { readAsset: async (path) => (path === 'logo.png' ? png : null) }
    )
    const frame = graph.getChildren(graph.getPages()[0].id)[0]

    expect(frame).toMatchObject({ strokes: [], paddingLeft: 10, paddingTop: 10 })
  })

  test('treats a masked box as a stacking context, its background under its negative layers', async () => {
    const png = await Bun.file(join(FIXTURES, 'absolute-constraint-figma.png')).bytes()
    const { graph } = await readHTMLDocument(
      `<style>body { margin: 0 }</style>
      <div style="position: relative; width: 40px; height: 40px; background: #f00; mask: url(logo.png) no-repeat">
        <b class="under" style="position: absolute; z-index: -1; width: 10px; height: 10px; background: #00f"></b>
      </div>`,
      { readAsset: async (path) => (path === 'logo.png' ? png : null) }
    )
    const frame = graph.getChildren(graph.getPages()[0].id)[0]

    expect(graph.getChildren(frame.id).map((child) => child.name)).toEqual([
      'mask',
      'background',
      'under'
    ])
  })

  test('clips an SVG mask that slices its viewBox to its picture', async () => {
    const wide =
      "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 10' preserveAspectRatio='xMidYMid slice'><path fill='black' d='M0 0h20v10H0z'/></svg>"
    const { graph } = await readHTMLDocument(
      `<style>body { margin: 0 }</style><i style="display: block; width: 100px; height: 100px; background: #f00; mask: url(wide.svg) no-repeat 0 0 / 10px 10px"></i>`,
      { readAsset: async (path) => (path === 'wide.svg' ? new TextEncoder().encode(wide) : null) }
    )
    const frame = graph.getChildren(graph.getPages()[0].id)[0]
    const clips = graph.flattenTree(frame.id).filter(({ node }) => node.isMask)

    // The 2:1 picture slices to fill its 10px square, which clips what it crops.
    expect(clips).toHaveLength(1)
    expect(clips[0]?.node).toMatchObject({ width: 10, height: 10 })
  })
})
