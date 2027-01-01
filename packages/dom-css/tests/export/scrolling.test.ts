import { describe, expect, it } from 'bun:test'

import {
  sceneNodeToDesignDocument,
  screenWithScrolling,
  SCROLLER,
  type DesignElement,
  type DesignNode
} from '@open-pencil/dom-css/export'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'

const elements = (nodes: readonly DesignNode[]) =>
  nodes.filter((node): node is DesignElement => node.type === 'element')

const names = (element: DesignElement | undefined) =>
  elements(element?.children ?? []).map(({ sourceSceneNode }) => sourceSceneNode?.name)

/** A 200 × 200 screen with `layers`, as a prototype plays it. */
function screen(props: Partial<SceneNode>, layers: Partial<SceneNode>[]) {
  const graph = new SceneGraph()
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
    width: 200,
    height: 200,
    ...props
  })
  for (const layer of layers)
    graph.createNode('FRAME', frame.id, { width: 40, height: 40, ...layer })
  const [projected] = elements(sceneNodeToDesignDocument(graph, frame.id).children)
  const shown = screenWithScrolling(projected)
  const [scroller] = elements(shown.children)
  return { projected, shown, scroller }
}

describe('a screen of a prototype', () => {
  it('scrolls its layers under the fixed ones, which an export does not', () => {
    const { projected, shown, scroller } = screen(
      { scrollDirection: 'VERTICAL', clipsContent: true },
      [
        { name: 'Tabs', y: 160, scrollBehavior: 'FIXED' },
        { name: 'Post', y: 400 }
      ]
    )
    expect(scroller.attrs).toHaveProperty(SCROLLER)
    expect(scroller.inlineStyle).toMatchObject({ 'overflow-x': 'hidden', 'overflow-y': 'auto' })
    expect(names(scroller)).toEqual(['Post'])
    expect(names(shown)).toEqual([undefined, 'Tabs'])
    expect(shown.inlineStyle?.overflow).toBe('clip')
    expect(names(projected)).toEqual(['Tabs', 'Post'])
    expect(projected.inlineStyle?.overflow).toBe('hidden')
  })

  it('has the same structure when it does not scroll, so layers two screens share keep theirs', () => {
    const { scroller } = screen({}, [{ name: 'Post' }])
    expect(scroller.attrs).toHaveProperty(SCROLLER)
    expect(names(scroller)).toEqual(['Post'])
    expect(scroller.inlineStyle).not.toHaveProperty('overflow-y')
  })

  it('draws a fixed layer laid out with the rest over those after it', () => {
    const { shown, scroller } = screen({ scrollDirection: 'VERTICAL', layoutMode: 'VERTICAL' }, [
      { name: 'Header', scrollBehavior: 'FIXED' },
      { name: 'Post' }
    ])
    const [header, post] = elements(scroller.children)
    expect(header.inlineStyle).toMatchObject({ position: 'sticky', 'z-index': '2' })
    expect(post.inlineStyle).not.toHaveProperty('z-index')
    expect(shown.inlineStyle?.isolation).toBe('isolate')
  })

  it('keeps fixed layers that overlap in the order they are stacked in', () => {
    const { scroller } = screen(
      {
        scrollDirection: 'VERTICAL',
        layoutMode: 'VERTICAL',
        itemSpacing: -40,
        itemReverseZIndex: true
      },
      [
        { name: 'Header', scrollBehavior: 'FIXED' },
        { name: 'Tabs', scrollBehavior: 'FIXED' }
      ]
    )
    const ranks = elements(scroller.children).map((child) => Number(child.inlineStyle?.['z-index']))
    expect(ranks).toEqual([3, 2])
  })

  it('sticks a layer placed by hand without moving the others', () => {
    const { scroller } = screen({ scrollDirection: 'VERTICAL' }, [
      { name: 'Header', x: 20, y: 30, scrollBehavior: 'STICKY' }
    ])
    expect(elements(scroller.children)[0].inlineStyle).toMatchObject({
      position: 'sticky',
      top: '0px',
      'margin-top': '30px',
      'margin-left': '20px',
      'margin-bottom': '-70px'
    })
  })
})
