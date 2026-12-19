import { describe, expect, test } from 'bun:test'

import {
  stateStyles,
  stateStylesToCSS,
  stateStylesToTailwind
} from '#dom-css/behaviours/states/index'
import { difference } from '#dom-css/behaviours/states/model'
import { supportedClasses } from '#dom-css/export/bundle/styles'
import { whenSupported } from '#dom-css/supports'

import {
  exportHTMLBundle,
  sceneNodesToDesignDocument,
  sceneNodesToTailwindJSX,
  type DesignNode,
  type ExportHTMLBundleOptions
} from '@open-pencil/dom-css/export'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'

import { buttonSet } from '../behaviours/fixtures/controls'

const SMOOTHED = { cornerRadius: 40, cornerSmoothing: 0.6 }

function layers(...props: Partial<SceneNode>[]) {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const ids = props.map(
    (each) => graph.createNode('FRAME', page.id, { width: 200, height: 200, ...each }).id
  )
  return { graph, ids }
}

async function page(options: ExportHTMLBundleOptions, ...props: Partial<SceneNode>[]) {
  const { graph, ids } = layers(...props)
  const { files } = await exportHTMLBundle(sceneNodesToDesignDocument(graph, ids), options)
  return String(files[0]?.content)
}

describe('smoothed corners behind @supports', () => {
  test('a fragment keeps the layer’s radius inline and brings the rule, once for equal corners', async () => {
    const html = await page({}, SMOOTHED, SMOOTHED, { cornerRadius: 8 })
    const name = 'op-corner-40px/47.12px/corner-shape:superellipse(1.29)'
    const selector = String.raw`.op-corner-40px\/47\.12px\/corner-shape\:superellipse\(1\.29\)`
    const rules = `${selector}{border-radius: 40px}@supports (corner-shape: round){${selector}{border-radius: 47.12px; corner-shape: superellipse(1.29)}}`
    expect(html.startsWith(`<style>${rules}</style>`)).toBe(true)
    expect(html.split(`class="${name}"`)).toHaveLength(3)
    // A style attribute would win over the rule.
    expect(html.slice(html.indexOf('</style>'))).not.toContain('border-radius: 40px')
    expect(html).toContain('border-radius: 8px')
  })

  test('corners bound to variables of any name keep rules of their own', () => {
    const corner = (variable: string): DesignNode => ({
      type: 'element',
      tagName: 'div',
      attrs: {},
      inlineStyle: {
        'border-radius': `var(--${variable})`,
        [whenSupported('border-radius')]: `calc(var(--${variable}) * 1.178)`,
        [whenSupported('corner-shape')]: 'superellipse(1.29)'
      },
      children: []
    })
    const names = ['角丸', '半径', 'a-b', 'a--b', 'a_b']
    const { nodes, css } = supportedClasses(names.map(corner))
    const classes = nodes.map((node) => (node.type === 'element' ? node.attrs.class : ''))
    expect(new Set(classes).size).toBe(names.length)
    for (const name of classes) expect(name).not.toContain(' ')
    expect(css.match(/@supports/g)).toHaveLength(names.length)
  })

  test('a fragment without smoothed corners brings no style element', async () => {
    expect(await page({}, { cornerRadius: 8 })).not.toContain('<style')
  })

  test('a standalone page writes the condition after the layer’s own rule', async () => {
    const html = await page({ html: 'standalone' }, SMOOTHED)
    expect(html).toMatch(
      /\.op-0\{[^}]*border-radius: 40px[^}]*\}@supports \(corner-shape: round\)\{\.op-0\{border-radius: 47\.12px; corner-shape: superellipse\(1\.29\)\}\}/
    )
  })

  test('Tailwind takes a supports variant, which Tailwind compiles', async () => {
    const { graph, ids } = layers(SMOOTHED)
    const jsx = sceneNodesToTailwindJSX(graph, ids)
    expect(jsx).toContain(' rounded-[40px] ')
    expect(jsx).toContain('supports-[corner-shape:round]:rounded-[47.12px]')
    expect(jsx).toContain('supports-[corner-shape:round]:[corner-shape:superellipse(1.29)]')
    const html = await page({ html: 'standalone', style: 'tailwind' }, SMOOTHED)
    expect(html).toMatch(/@supports \(corner-shape:\s?round\) \{[^@]*border-radius: 47\.12px/)
  })

  test('a variant that drops the smoothing sets its own radius back behind the condition', async () => {
    const { graph, set } = buttonSet()
    const variants = graph.getChildren(set.id)
    for (const variant of variants)
      graph.updateNode(variant.id, { width: 200, height: 200, ...SMOOTHED })
    const plain = variants.at(-1)
    if (!plain) throw new Error('No variants')
    graph.updateNode(plain.id, { cornerRadius: 8, cornerSmoothing: 0 })
    const styles = stateStyles(graph, set)
    if (!styles) throw new Error('No state styles')

    const { css } = await stateStylesToCSS(styles)
    const conditions = [
      ...css.matchAll(/@supports \(corner-shape: round\) \{ ([^{]+) \{ ([^}]*) \} \}/g)
    ]
    const [rest, dropped] = [conditions.at(0), conditions.at(-1)]
    expect(rest?.[2]).toBe('border-radius: 47.12px; corner-shape: superellipse(1.29);')
    expect(dropped?.[2]).toBe('border-radius: 8px; corner-shape: round;')
    expect(dropped?.[1]).not.toBe(rest?.[1])
    // Each condition follows its own rule, so a later state still wins over an earlier one.
    for (const [whole, selector] of conditions)
      expect(css.indexOf(`${selector} {`)).toBeLessThan(css.indexOf(whole))

    const root = stateStylesToTailwind(styles).children[0]
    const classes = root?.type === 'element' ? (root.attrs.class ?? '') : ''
    expect(classes).toContain(' supports-[corner-shape:round]:rounded-[47.12px]')
    expect(classes).toMatch(/\S+:supports-\[corner-shape:round\]:rounded-lg/)
  })

  test('a variant keeps its corners when it has four radii and the rest one, or the other way', () => {
    const sides = ['top-left', 'top-right', 'bottom-right', 'bottom-left']
    /** The four radii a browser without `corner-shape` ends with, declarations applied in order. */
    const drawn = (...styles: Record<string, string>[]) => {
      const radii = new Map(sides.map((side) => [side, '0px']))
      for (const [property, value] of styles.flatMap((style) => Object.entries(style))) {
        const values = value === 'unset' ? ['0px'] : value.split(' ')
        if (property === 'border-radius')
          for (const [index, side] of sides.entries()) radii.set(side, values[index] ?? values[0])
        const side = /^border-(.+-.+)-radius$/.exec(property)?.[1]
        if (side) radii.set(side, values[0])
      }
      return [...radii.values()]
    }
    const one = { 'border-radius': '40px' }
    const four = { 'border-top-left-radius': '8px', 'border-bottom-right-radius': '4px' }
    expect(drawn(one, difference(one, four))).toEqual(['8px', '0px', '4px', '0px'])
    expect(drawn(four, difference(four, one))).toEqual(['40px', '40px', '40px', '40px'])
    expect(drawn(one, difference(one, { 'border-radius': '8px' }))).toEqual(
      drawn({ 'border-radius': '8px' })
    )
    expect(drawn(one, difference(one, {}))).toEqual(drawn({}))
  })
})
