import { describe, expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { createSVGNodes, loadSVGStyles } from '@open-pencil/core/io/formats/svg'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { colorToHex } from '@open-pencil/scene-graph/color'

import { svgStyleEngine } from '#core/io/formats/svg/styles/engine'
import { withStylesheetStyles } from '#core/io/formats/svg/styles/sheets'
import { compileScript } from '#core/tools/analyze/eval/wrap'

/** Each layer SVG import makes, by name, with its paints, opacity, and whether it shows. */
function layers(svg: string) {
  const graph = new SceneGraph()
  const root = createSVGNodes(graph, graph.getPages()[0].id, svg)
  if (!root) throw new Error('Nothing imported')
  return Object.fromEntries(
    graph
      .flattenTree(root.id)
      .filter(({ node }) => node.id !== root.id)
      .map(({ node }) => [node.name, layerStyle(node)])
  )
}

function layerStyle(node: SceneNode) {
  const paint = (paints: SceneNode['fills']) =>
    paints.map((p) => (p.type === 'SOLID' ? colorToHex(p.color) : p.type)).join(' ')
  return {
    fill: paint(node.fills),
    stroke: paint(node.strokes),
    opacity: node.opacity,
    visible: node.visible,
    ...(node.type === 'TEXT' ? { weight: node.fontWeight } : {})
  }
}

describe('SVG import applies the SVG’s own stylesheets', async () => {
  await loadSVGStyles()

  test('as a browser cascades them over presentation attributes and under inline styles', () => {
    const imported = layers(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 20">
      <style><![CDATA[
        .st0 { fill: #FF0000 }
        .st1 { fill: none; stroke: #00FF00; stroke-width: 3 }
        rect.st2 { fill: #0000FF }
        .half { opacity: .5 }
        .gone { display: none }
      ]]></style>
      <rect id="byClass" class="st0" width="10" height="10"/>
      <rect id="overAttribute" class="st1" fill="#123456" x="20" width="10" height="10"/>
      <rect id="underInline" class="st2" style="fill:#ABCDEF" x="40" width="10" height="10"/>
      <rect id="faded" class="half" fill="#123456" x="60" width="10" height="10"/>
      <rect id="hidden" class="gone" x="80" width="10" height="10"/>
      <rect id="plain" fill="#123456" y="10" width="10" height="10"/>
    </svg>`)

    expect(imported.byClass).toMatchObject({ fill: '#FF0000', stroke: '' })
    expect(imported.overAttribute).toMatchObject({ fill: '', stroke: '#00FF00' })
    expect(imported.underInline).toMatchObject({ fill: '#ABCDEF' })
    expect(imported.faded).toMatchObject({ fill: '#123456', opacity: 0.5 })
    expect(imported.hidden).toMatchObject({ visible: false })
    expect(imported.plain).toMatchObject({ fill: '#123456', opacity: 1, visible: true })
  })

  test('keeps paint references and what groups pass down to their shapes', () => {
    const imported = layers(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20">
      <style>.warm { fill: #FF8800 } .ramp { fill: url(#ramp) }</style>
      <defs><linearGradient id="ramp"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#FFF"/></linearGradient></defs>
      <g id="group" class="warm"><rect id="inherits" width="10" height="10"/></g>
      <rect id="gradient" class="ramp" x="20" width="10" height="10"/>
    </svg>`)

    expect(imported.inherits).toMatchObject({ fill: '#FF8800' })
    expect(imported.gradient).toMatchObject({ fill: 'GRADIENT_LINEAR' })
  })

  test('gives text the weight a rule sets over its attribute', () => {
    const imported = layers(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40">
      <style>.light { font-weight: 300 } .heavy { font-weight: 800 }</style>
      <text id="light" class="light" font-weight="bold" font-family="Inter" y="15">Light</text>
      <text id="heavy" class="heavy" font-family="Inter" y="35">Heavy</text>
    </svg>`)

    // SVG text imports as Regular or Bold, as Figma does.
    expect(imported.light).toMatchObject({ weight: 400 })
    expect(imported.heavy).toMatchObject({ weight: 700 })
  })

  test('places a text anchor using the direction a rule sets over its attribute', () => {
    const graph = new SceneGraph()
    const root = createSVGNodes(
      graph,
      graph.getPages()[0].id,
      `<svg width="200" height="80">
      <style>.rtl { direction: rtl } :where(.centered) { text-anchor: middle }</style>
      <text class="rtl" direction="ltr" text-anchor="end" x="150" y="25">Label</text>
      <text class="rtl centered" text-anchor="end" x="150" y="65">Centered</text>
    </svg>`
    )
    if (!root) throw new Error('Nothing imported')
    const [text, centered] = graph.getChildren(root.id)

    expect(text).toMatchObject({ textDirection: 'RTL', textAlignHorizontal: 'LEFT', x: 150 })
    expect(centered).toMatchObject({ textDirection: 'RTL', textAlignHorizontal: 'CENTER' })
    expect(centered && centered.x + centered.width / 2).toBeCloseTo(150)
  })

  test('a layered text-anchor rule wins over the SVG presentation attribute', () => {
    const graph = new SceneGraph()
    const root = createSVGNodes(
      graph,
      graph.getPages()[0].id,
      `<svg width="200" height="80" direction="rtl">
      <style>@layer labels { text { text-anchor: middle } }</style>
      <text text-anchor="end" x="150" y="25">Centered</text>
    </svg>`
    )
    if (!root) throw new Error('Nothing imported')
    const centered = graph.getChildren(root.id)[0]

    expect(centered).toMatchObject({ textDirection: 'RTL', textAlignHorizontal: 'CENTER' })
    expect(centered && centered.x + centered.width / 2).toBeCloseTo(150)
  })

  test('replaces an attribute with a rule equal to what the element inherits or starts from', () => {
    const imported = layers(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 10">
      <style>.red { fill: #FF0000 } .solid { opacity: 1 } .shown { display: inline }</style>
      <g fill="#FF0000"><rect id="inGroup" class="red" fill="#0000FF" width="10" height="10"/></g>
      <rect id="reset" class="solid" opacity="0.3" x="10" width="10" height="10"/>
      <rect id="unhidden" class="shown" display="none" x="20" width="10" height="10"/>
    </svg>`)

    expect(imported.inGroup).toMatchObject({ fill: '#FF0000' })
    expect(imported.reset).toMatchObject({ opacity: 1 })
    expect(imported.unhidden).toMatchObject({ visible: true })
  })

  test('matches selectors that count siblings, its stylesheet among them', () => {
    const imported = layers(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10">
      <style>rect:nth-child(2) { fill: #FF0000 } *::before { content: ''; display: block }</style>
      <rect id="second" width="10" height="10"/>
      <rect id="third" x="10" width="10" height="10"/>
    </svg>`)

    expect(imported.second).toMatchObject({ fill: '#FF0000' })
    expect(imported.third).toMatchObject({ fill: '#000000' })
  })

  test('paints currentColor in the color a rule gives the SVG, over its attribute', () => {
    const imported =
      layers(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10" color="#0000FF">
      <style>svg { color: #FF0000 } .tinted { fill: currentColor }</style>
      <rect id="byRule" class="tinted" width="10" height="10"/>
      <rect id="byAttribute" fill="currentColor" x="10" width="10" height="10"/>
    </svg>`)

    expect(imported.byRule).toMatchObject({ fill: '#FF0000' })
    expect(imported.byAttribute).toMatchObject({ fill: '#FF0000' })
  })

  test('paints currentColor in a color a rule gives every element', () => {
    const imported = layers(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">
      <style>* { color: #FF0000 } rect { fill: currentColor }</style>
      <rect id="shape" width="10" height="10"/>
    </svg>`)

    expect(imported.shape).toMatchObject({ fill: '#FF0000' })
  })

  test('paints what a rule matching every element gives the shapes', () => {
    const imported = layers(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">
      <style>* { fill: #FF0000; stroke: #00FF00 }</style>
      <rect id="shape" width="10" height="10"/>
    </svg>`)

    expect(imported.shape).toMatchObject({ fill: '#FF0000', stroke: '#00FF00' })
  })

  test('gives gradient stops the colors a rule sets', () => {
    const graph = new SceneGraph()
    const root = createSVGNodes(
      graph,
      graph.getPages()[0].id,
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">
        <style>.from { stop-color: #FF0000; stop-opacity: .5 } .to { stop-color: #0000FF }</style>
        <defs><linearGradient id="ramp"><stop class="from" stop-color="#00FF00" offset="0"/><stop class="to" offset="1"/></linearGradient></defs>
        <rect fill="url(#ramp)" width="10" height="10"/>
      </svg>`
    )
    if (!root) throw new Error('Nothing imported')
    const stops = graph.getChildren(root.id)[0]?.fills[0]?.gradientStops
    expect(stops?.map(({ color }) => color)).toEqual([
      { r: 1, g: 0, b: 0, a: 0.5 },
      { r: 0, g: 0, b: 1, a: 1 }
    ])
  })

  test('gives a gradient stop a rule paints in currentColor the color it has there', () => {
    const graph = new SceneGraph()
    const root = createSVGNodes(
      graph,
      graph.getPages()[0].id,
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">
        <style>stop { stop-color: currentColor }</style>
        <defs><linearGradient id="ramp" color="#0000FF"><stop stop-color="#00FF00" offset="0"/><stop offset="1"/></linearGradient></defs>
        <rect fill="url(#ramp)" width="10" height="10"/>
      </svg>`
    )
    if (!root) throw new Error('Nothing imported')
    const stops = graph.getChildren(root.id)[0]?.fills[0]?.gradientStops
    expect(stops?.map(({ color }) => color)).toEqual([
      { r: 0, g: 0, b: 1, a: 1 },
      { r: 0, g: 0, b: 1, a: 1 }
    ])
  })

  test('applies what it can of a sheet that imports another, without fetching it', () => {
    const imported = layers(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">
      <style>@import url("https://example.com/more.css"); .st0 { fill: #FF0000 }</style>
      <rect id="shape" class="st0" width="10" height="10"/>
    </svg>`)

    expect(imported.shape).toMatchObject({ fill: '#FF0000' })
  })

  test('leaves SVG without stylesheets as it was written', () => {
    const engine = svgStyleEngine()
    if (!engine) throw new Error('The SVG style engine did not load')
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="red" width="1" height="1"/></svg>'

    expect(withStylesheetStyles(svg, engine)).toBe(svg)
  })

  test('in a script’s figma.createNodeFromSvg, which returns at once', async () => {
    const figma = new FigmaAPI(new SceneGraph())
    const script = compileScript(`
      const frame = figma.createNodeFromSvg('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><style>.st0{fill:#FF0000}</style><rect class="st0" width="10" height="10"/></svg>')
      return frame.children[0].fills[0].color
    `)

    expect(await script(figma)).toMatchObject({ r: 1, g: 0, b: 0 })
  })
})
