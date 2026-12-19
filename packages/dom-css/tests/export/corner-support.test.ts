import { describe, expect, test } from 'bun:test'

import {
  stateStyles,
  stateStylesToCSS,
  stateStylesToTailwind
} from '#dom-css/behaviours/states/index'

import {
  exportHTMLBundle,
  sceneNodesToDesignDocument,
  sceneNodesToTailwindJSX,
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
    const rule =
      '@supports (corner-shape: round){.op-corner-47_12px-superellipse-1_29{border-radius: 47.12px !important; corner-shape: superellipse(1.29) !important}}'
    expect(html.startsWith(`<style>${rule}</style>`)).toBe(true)
    expect(html.match(/class="op-corner-47_12px-superellipse-1_29"/g)).toHaveLength(2)
    expect(html.match(/border-radius: 40px/g)).toHaveLength(2)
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
})
