import { describe, expect, test } from 'bun:test'

import { parse as parseCSS, type CSSStyleRuleLike } from '@acemir/cssom'
import { parse as parseStylesheet, walk } from 'css-tree'
import { parse, type DefaultTreeAdapterTypes } from 'parse5'

import { exportHTMLBundle, sceneNodeToDesignDocument } from '@open-pencil/dom-css/export'
import { SceneGraph } from '@open-pencil/scene-graph'

/** A standalone page of `rootId`'s export. */
async function page(graph: SceneGraph, rootId: string) {
  const bundle = await exportHTMLBundle(sceneNodeToDesignDocument(graph, rootId), {
    html: 'standalone'
  })
  const entry = bundle.files.find((file) => file.path === bundle.entrypoint)
  if (typeof entry?.content !== 'string') throw new Error('Expected an HTML page')
  return entry.content
}

type ParentNode = DefaultTreeAdapterTypes.ParentNode
type Element = DefaultTreeAdapterTypes.Element

/** The elements of a parsed page, depth first. */
function elementsOf(node: ParentNode): Element[] {
  return node.childNodes.flatMap((child) =>
    'tagName' in child ? [child, ...elementsOf(child)] : []
  )
}

/** The style rules of a page's `<style>` elements. */
function styleRules(elements: Element[]): CSSStyleRuleLike[] {
  const css = elements
    .filter((element) => element.tagName === 'style')
    .flatMap((element) => element.childNodes.map((child) => ('value' in child ? child.value : '')))
    .join('\n')
  return parseCSS(css).cssRules.filter(
    (rule): rule is CSSStyleRuleLike =>
      typeof rule === 'object' && rule !== null && 'selectorText' in rule
  )
}

/**
 * Reads a standalone page: the `position` its stylesheet gives a layer's element through the
 * class it takes. Fails when the layer's element or its class's rule is not there.
 */
function positionOf(html: string) {
  const elements = elementsOf(parse(html))
  const attribute = (element: Element, name: string) =>
    element.attrs.find((attr) => attr.name === name)?.value
  const rules = styleRules(elements)
  return (layerId: string) => {
    const element = elements.find((each) => attribute(each, 'data-open-pencil-node-id') === layerId)
    const className = element && attribute(element, 'class')
    if (!className) throw new Error(`No element with a class for layer ${layerId}`)
    const rule = rules.find((each) => each.selectorText === `.${className}`)
    if (!rule) throw new Error(`No rule for .${className}`)
    return rule.style.getPropertyValue('position')
  }
}

describe('layers in a standalone page', () => {
  test("a layer in auto layout stays in its parent's flow, which a hugging parent sizes by", async () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, { width: 400, height: 200 })
    const button = graph.createNode('FRAME', frame.id, {
      name: 'Button',
      x: 40,
      y: 60,
      width: 120,
      height: 40,
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'HUG',
      paddingLeft: 16,
      paddingRight: 16,
      itemSpacing: 8
    })
    const label = graph.createNode('TEXT', button.id, {
      name: 'Label',
      x: 16,
      y: 10,
      width: 88,
      height: 20,
      text: 'Start listening',
      textAutoResize: 'WIDTH_AND_HEIGHT'
    })
    const position = positionOf(await page(graph, frame.id))
    // The button is pinned where the frame has it; its label is laid out inside it.
    expect(position(button.id)).toBe('absolute')
    expect(position(label.id)).toBe('')
  })

  test('keeps a font name that closes the stylesheet inside it', async () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, { width: 200, height: 100 })
    const family = 'Evil</style><script>alert(1)</script>'
    graph.createNode('TEXT', frame.id, { text: 'Hi', fontFamily: family, width: 100, height: 20 })
    const elements = elementsOf(parse(await page(graph, frame.id)))
    expect(elements.filter((element) => element.tagName === 'script')).toEqual([])
    const families = styleRules(elements).map((rule) => rule.style.getPropertyValue('font-family'))
    // `</style` is written `<\/style`, which CSS reads back as it was, so the page's parser
    // stays in the stylesheet; a script tag there is only text.
    expect(families).toContain("'Evil<\\/style><script>alert(1)</script>'")
  })
})

describe('fonts shipped with a standalone page', () => {
  test('load from their files, wherever the stylesheet is', async () => {
    const graph = new SceneGraph()
    const text = graph.createNode('TEXT', graph.getPages()[0].id, {
      text: 'Hi',
      fontFamily: 'Inter',
      width: 40,
      height: 20
    })
    const { files } = await exportHTMLBundle(sceneNodeToDesignDocument(graph, text.id), {
      html: 'standalone',
      assets: 'external',
      assetBasePath: 'card assets',
      fonts: async (requests, folder) =>
        requests.map(({ family, weight }) => ({
          family,
          weight,
          style: 'normal',
          format: 'woff2',
          path: `${folder}/inter.woff2`,
          content: new Uint8Array([1])
        }))
    })
    const stylesheet = files.find((file) => file.path.endsWith('.css'))
    if (typeof stylesheet?.content !== 'string') throw new Error('Expected a stylesheet')
    const urls: string[] = []
    walk(parseStylesheet(stylesheet.content), (node) => {
      if (node.type === 'Url') urls.push(node.value)
    })
    const page = 'https://example.test/'
    const loaded = urls.map((url) => new URL(url, new URL(stylesheet.path, page)).href)
    const shipped = files.filter((file) => file.path.endsWith('.woff2'))
    expect(loaded).toEqual(shipped.map((file) => new URL(file.path, page).href))
    expect(loaded).toHaveLength(1)
  })
})
