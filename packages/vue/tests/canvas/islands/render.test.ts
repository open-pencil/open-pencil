import { describe, expect, test } from 'bun:test'

import { isVNode, type VNode } from 'vue'

import {
  CORNER_SHAPE_SUPPORT,
  sceneNodeToDesignDocument,
  type DesignElement,
  type LayerMotion
} from '@open-pencil/dom-css/export'
import { SceneGraph, type Effect } from '@open-pencil/scene-graph'
import { easingPreset } from '@open-pencil/scene-graph/variables'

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

/** Runs `run` with browser globals Bun lacks, and takes them away after. */
function withGlobals<T>(globals: Record<string, unknown>, run: () => T): T {
  const before = Object.keys(globals).map(
    (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const
  )
  for (const [name, value] of Object.entries(globals))
    Object.defineProperty(globalThis, name, { configurable: true, value })
  try {
    return run()
  } finally {
    for (const [name, descriptor] of before)
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else Reflect.deleteProperty(globalThis, name)
  }
}

describe('preview island elements', () => {
  // Vue compares styles by identity, and setting them again is most of what a change costs.
  test('a layer that looks the same keeps the style it was rendered with', () => {
    const styled = (color: string): DesignElement => ({
      ...element('div', {}),
      inlineStyle: { color }
    })
    const kept = { ...context, styles: new Map() }
    const style = (color: string) => renderElement(kept, styled(color), 'Box').props?.style
    const red = style('red')
    expect(style('red')).toBe(red)
    expect(style('blue')).toEqual({ color: 'blue' })
  })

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

  test('a smoothed corner draws and moves as this browser can', () => {
    const at = (time: number, value: number) => ({
      time,
      value: { type: 'FLOAT' as const, value },
      easing: easingPreset('LINEAR')
    })
    const graph = new SceneGraph()
    const card = graph.createNode('FRAME', graph.getPages()[0].id, {
      width: 400,
      height: 300,
      cornerRadius: 40,
      cornerSmoothing: 0.6,
      keyframeTracks: { width: { operation: 'SET', keyframes: [at(0, 400), at(1, 80)] } }
    })
    const layer = sceneNodeToDesignDocument(graph, card.id).children[0]
    if (layer?.type !== 'element') throw new Error('Expected an element')
    const registered: LayerMotion[] = []
    const timeline = {
      playing: true,
      register: (_path: string, _element: Element | null, motion: LayerMotion) =>
        void registered.push(motion)
    }
    /** The card's style, and the motion its timeline is handed. */
    const drawn = () => {
      const node = renderElement({ ...context, timeline }, layer, 'Card')
      // Vue calls this with the element once it is in the page.
      const mounted = Array.isArray(node.ref) ? undefined : node.ref?.r
      if (typeof mounted === 'function') mounted(null, {})
      return { style: node.props?.style, motion: registered.at(-1) }
    }
    const round = withGlobals({ Element: Object }, drawn)
    expect(round.style).toMatchObject({ 'border-radius': '40px' })
    expect(round.style).not.toHaveProperty('corner-shape')
    expect(round.motion).toBe(layer.motion)

    const CSS = { supports: (condition: string) => condition === CORNER_SHAPE_SUPPORT }
    const smoothed = withGlobals({ Element: Object, CSS }, drawn)
    expect(smoothed.style).toMatchObject({
      'border-radius': '47.12px',
      'corner-shape': 'superellipse(1.29)'
    })
    expect(layer.motion?.smoothed).toBeDefined()
    expect(smoothed.motion).toBe(layer.motion?.smoothed)
  })

  test('a layer in a section plays on the timeline of its own frame', () => {
    const graph = new SceneGraph()
    const section = graph.createNode('SECTION', graph.getPages()[0].id, { name: 'Section' })
    const spin = { motionPresets: [{ kind: 'rotation' as const, settings: {}, offset: 0 }] }
    const [first, second] = ['First', 'Second'].map((name) => {
      const frame = graph.createNode('FRAME', section.id, { name })
      graph.createNode('RECTANGLE', frame.id, { name: 'Dot', width: 10, height: 10, ...spin })
      return frame.id
    })
    const [root] = sceneNodeToDesignDocument(graph, section.id).children
    const frames = new Map<string, string>()
    const timeline = {
      playing: true,
      register: (path: string, _element: Element | null, _motion: LayerMotion, frameId: string) =>
        void frames.set(path, frameId)
    }
    const mount = (node: unknown): void => {
      if (Array.isArray(node)) return node.forEach(mount)
      if (!isVNode(node)) return
      const mounted = Array.isArray(node.ref) ? undefined : node.ref?.r
      if (typeof mounted === 'function') mounted(null, {})
      mount(node.children)
    }
    withGlobals({ Element: Object }, () =>
      mount(renderNode({ ...context, graph, rootId: section.id, timeline }, root, ''))
    )
    expect(Object.fromEntries(frames)).toEqual({ 'First/Dot': first, 'Second/Dot': second })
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
