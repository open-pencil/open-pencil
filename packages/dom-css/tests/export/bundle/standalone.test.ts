import { describe, expect, test } from 'bun:test'

import { parse as parseCSS, type CSSStyleRuleLike } from '@acemir/cssom'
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

/**
 * Reads a standalone page: the `position` its stylesheet gives a layer's element through the
 * class it takes. Fails when the layer's element or its class's rule is not there.
 */
function positionOf(html: string) {
  const elements = elementsOf(parse(html))
  const attribute = (element: Element, name: string) =>
    element.attrs.find((attr) => attr.name === name)?.value
  const css = elements
    .filter((element) => element.tagName === 'style')
    .flatMap((element) => element.childNodes.map((child) => ('value' in child ? child.value : '')))
    .join('\n')
  const rules = parseCSS(css).cssRules.filter(
    (rule): rule is CSSStyleRuleLike =>
      typeof rule === 'object' && rule !== null && 'selectorText' in rule
  )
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
})
