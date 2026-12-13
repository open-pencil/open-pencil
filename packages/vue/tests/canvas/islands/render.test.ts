import { describe, expect, test } from 'bun:test'

import type { VNode } from 'vue'

import { sceneNodeToDesignDocument, type DesignElement } from '@open-pencil/dom-css/export'
import { SceneGraph, type Effect } from '@open-pencil/scene-graph'

import { renderElement, renderNode, type IslandRenderContext } from '#vue/canvas/islands/render'
import { createIslandState } from '#vue/canvas/islands/state'

const context: IslandRenderContext = {
  graph: new SceneGraph(),
  rootId: '',
  controls: new Map(),
  roles: new Map(),
  state: createIslandState(new Map()),
  transitions: new Map()
}

const element = (tagName: string, attrs: Record<string, string>): DesignElement => ({
  type: 'element',
  tagName,
  attrs,
  children: [{ type: 'text', text: 'View in shadcn' }]
})

describe('preview island elements', () => {
  // The shadcn/ui kit links its "View in Shadcn" labels to the docs; following one in preview
  // must not take the editor away from the document.
  test("a text's link opens in a new tab", () => {
    const link = renderElement(context, element('a', { href: 'https://ui.shadcn.com' }), 'Link')
    expect(link.props).toMatchObject({
      href: 'https://ui.shadcn.com',
      target: '_blank',
      rel: 'noopener noreferrer'
    })
  })

  test('a layer plays the transition of the control it is in, the nearest one', () => {
    const transitions = new Map([
      ['Switch', { 'transition-duration': '250ms' }],
      ['Switch/Inner', { 'transition-duration': '100ms' }]
    ])
    const style = (path: string) =>
      renderElement({ ...context, transitions }, element('div', {}), path).props?.style
    expect(style('Switch/Knob')).toMatchObject({ 'transition-duration': '250ms' })
    expect(style('Switch/Inner/Dot')).toMatchObject({ 'transition-duration': '100ms' })
    expect(style('Other')).not.toHaveProperty('transition-duration')
  })

  test('an accordion header drawn as a heading keeps its look, not the heading’s margins', () => {
    const header = renderElement(
      context,
      { ...element('div', {}), inlineStyle: { display: 'flex', 'font-size': '14px' } },
      'Header',
      { tag: 'h3' }
    )
    expect(header.type).toBe('h3')
    expect(header.props?.style).toMatchObject({ margin: '0', display: 'flex', 'font-size': '14px' })
  })

  test('other elements get no link attributes', () => {
    const frame = renderElement(context, element('div', {}), 'Frame')
    expect(frame.props?.target).toBeUndefined()
  })
})

describe('a layer’s blended drop shadows in a preview island', () => {
  const blended = (blendMode: Effect['blendMode']): Effect => ({
    type: 'DROP_SHADOW',
    radius: 4,
    spread: 0,
    offset: { x: 0, y: 4 },
    color: { r: 0, g: 0, b: 0, a: 0.5 },
    visible: true,
    blendMode
  })

  function projectedRoot() {
    const graph = new SceneGraph()
    const root = graph.createNode('FRAME', graph.getPages()[0].id, { width: 200, height: 200 })
    graph.createNode('FRAME', root.id, {
      name: 'Box',
      width: 50,
      height: 50,
      effects: [blended('MULTIPLY'), blended('SCREEN')]
    })
    const [projected] = sceneNodeToDesignDocument(graph, root.id, { placeRoots: false }).children
    if (projected?.type !== 'element') {
      throw new Error('Expected the root element')
    }
    return { graph, root, projected }
  }

  function rendered() {
    const { graph, root, projected } = projectedRoot()
    const transitions = new Map([['Box', { 'transition-duration': '250ms' }]])
    const island = renderNode({ ...context, graph, rootId: root.id, transitions }, projected, '')
    if (typeof island === 'string') {
      throw new TypeError('Expected a rendered root')
    }
    const [box] = island.children as VNode[]
    return { box, shadows: box.children as VNode[] }
  }

  test('take keys of their own, not their layer’s', () => {
    const { box, shadows } = rendered()
    const keys = shadows.map((shadow) => shadow.key)
    expect(new Set([box.key, ...keys]).size).toBe(3)
  })

  test('stay beside content a role puts in place of the layer’s own', () => {
    const { graph, root, projected } = projectedRoot()
    const [box] = projected.children
    if (box?.type !== 'element') {
      throw new Error('Expected the layer')
    }
    const replaced = renderElement({ ...context, graph, rootId: root.id }, box, 'Box', {
      children: () => ['Value']
    })
    const children = replaced.children as (VNode | string)[]
    expect(children.slice(0, 2).map((child) => typeof child !== 'string' && child.key)).toEqual([
      'Box\0shadow0',
      'Box\0shadow1'
    ])
    expect(children.slice(2)).toEqual(['Value'])
  })

  test('are no layer of the island, yet ease with their layer', () => {
    const { shadows } = rendered()
    for (const shadow of shadows) {
      expect(shadow.props?.['data-layer']).toBeUndefined()
      expect(shadow.props?.style).toMatchObject({ 'transition-duration': '250ms' })
    }
  })
})
