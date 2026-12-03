import { describe, expect, test } from 'bun:test'

import {
  sceneGraphToDesignDocument,
  sceneNodeToDesignDocument,
  type DesignElement,
  type DesignNode
} from '@open-pencil/dom-css/export'
import { SceneGraph } from '@open-pencil/scene-graph'
import {
  createSlide,
  createSlideGrid,
  createSlideRow,
  defaultLayerAnimation
} from '@open-pencil/scene-graph/slides'

function element(node: DesignNode | undefined): DesignElement {
  if (node?.type !== 'element') throw new Error('Expected an element')
  return node
}

/** A slide whose title fades in as it appears, then a box that slides in on the first click. */
function deck() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const slide = createSlide(graph, createSlideRow(graph, createSlideGrid(graph, page.id).id).id)
  graph.createNode('RECTANGLE', slide.id, {
    name: 'Title',
    width: 600,
    height: 80,
    animation: { ...defaultLayerAnimation(0), style: 'FADE', trigger: 'AFTER_PREVIOUS' }
  })
  graph.createNode('RECTANGLE', slide.id, {
    name: 'Box',
    width: 200,
    height: 100,
    animation: defaultLayerAnimation(1)
  })
  return { graph, slide }
}

describe('slide builds in HTML export', () => {
  test('a step that plays as the slide appears runs; one that waits for a click is paused', () => {
    const { graph, slide } = deck()
    const document = sceneNodeToDesignDocument(graph, slide.id)
    const root = element(document.children[0])
    const [title, box] = root.children.map(element)
    expect(root.attrs['data-build-slide']).toBe('')
    expect(title.inlineStyle?.animation).toMatch(/ 0\.6s linear 1 both$/)
    expect(title.attrs['data-build-step']).toBeUndefined()
    expect(box.inlineStyle?.animation).toContain('both paused')
    expect(box.attrs['data-build-step']).toBe('1')
    // The box comes in from the left as it fades in, over the step's 0.6 s.
    expect(document.keyframes?.join(' ')).toContain('translate: -300px 0px')
    expect(document.scripts).toHaveLength(1)
  })

  test("a slide marked for its build's clicks keeps its own motion", () => {
    const { graph, slide } = deck()
    graph.updateNode(slide.id, {
      keyframeTracks: {
        opacity: {
          operation: 'SET',
          keyframes: [
            { time: 0, value: { type: 'FLOAT', value: 0 }, easing: { easing: 'LINEAR' } },
            { time: 1, value: { type: 'FLOAT', value: 1 }, easing: { easing: 'LINEAR' } }
          ]
        }
      }
    })
    const root = element(sceneNodeToDesignDocument(graph, slide.id).children[0])
    expect(root.attrs['data-build-slide']).toBe('')
    expect(root.inlineStyle?.animation).toBeDefined()
  })

  test('a click step with no length still waits for its click, hidden', () => {
    const { graph, slide } = deck()
    const box = graph.getChildren(slide.id)[1]
    graph.updateNode(box.id, { animation: box.animation && { ...box.animation, duration: 0 } })
    const [, exported] = element(
      sceneNodeToDesignDocument(graph, slide.id).children[0]
    ).children.map(element)
    expect(exported.attrs['data-build-step']).toBe('1')
    expect(exported.inlineStyle?.animation).toContain('both paused')
  })

  test('a build fades a layer to its own opacity, as the presenter draws it', () => {
    const { graph, slide } = deck()
    const box = graph.getChildren(slide.id)[1]
    graph.updateNode(box.id, { opacity: 0.4 })
    const document = sceneNodeToDesignDocument(graph, slide.id)
    const fade = document.keyframes?.find(
      (rule) => rule.includes('box') && rule.includes('opacity')
    )
    expect(fade).toContain('100% { opacity: 0.4 }')
  })

  test('a layer exported without its slide plays its step, with no click to wait for', () => {
    const { graph, slide } = deck()
    const box = graph.getChildren(slide.id)[1]
    const exported = element(sceneNodeToDesignDocument(graph, box.id).children[0])
    expect(exported.attrs['data-build-step']).toBeUndefined()
    expect(exported.inlineStyle?.animation).not.toContain('paused')
  })

  test("a slide's layers exported without the slide play their steps", () => {
    const { graph, slide } = deck()
    const document = sceneGraphToDesignDocument(graph, { rootId: slide.id })
    const box = element(document.children[1])
    expect(box.attrs['data-build-step']).toBeUndefined()
    expect(box.inlineStyle?.animation).not.toContain('paused')
  })

  test('a slide with no step waiting for a click carries no script', () => {
    const { graph, slide } = deck()
    for (const node of graph.getChildren(slide.id))
      graph.updateNode(node.id, {
        animation: node.animation && { ...node.animation, trigger: 'AFTER_PREVIOUS' }
      })
    const document = sceneNodeToDesignDocument(graph, slide.id)
    expect(element(document.children[0]).attrs['data-build-slide']).toBeUndefined()
    expect(document.scripts).toBeUndefined()
  })
})
