import { describe, expect, test } from 'bun:test'

import { sceneNodeToDesignDocument } from '#dom-css/export/index'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { NO_TURN, type TransformOrigin } from '@open-pencil/scene-graph/transform3d'

const turned = { ...NO_TURN, rotateX: 10, rotateY: -20, backfaceVisible: true, visible: true }
const LEFT: TransformOrigin = {
  x: { unit: 'PERCENT', value: 0 },
  y: { unit: 'PIXELS', value: 30 }
}

/** The style of a layer with `changes` in a frame with `scene`, and the frame's own. */
function styles(changes: Partial<SceneNode>, frameChanges: Partial<SceneNode> = {}) {
  const graph = new SceneGraph()
  const size = { width: 100, height: 100 }
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, { ...size, ...frameChanges })
  graph.createNode('RECTANGLE', frame.id, { ...size, ...changes })
  const [element] = sceneNodeToDesignDocument(graph, frame.id).children
  if (element.type !== 'element') throw new Error('The frame is not an element')
  const [child] = element.children
  if (child.type !== 'element') throw new Error('The layer is not an element')
  return { frame: element.inlineStyle ?? {}, layer: child.inlineStyle ?? {} }
}

describe('a layer turned out of the plane', () => {
  test('turns about its origin', () => {
    expect(styles({ transform3d: turned, transformOrigin: LEFT }).layer).toMatchObject({
      transform: 'rotateX(10deg) rotateY(-20deg)',
      'transform-origin': '0% 30px'
    })
  })

  test('keeps the centre for its flat turn, moving to its origin and back for the rest', () => {
    const { layer } = styles({ rotation: 30, transform3d: turned, transformOrigin: LEFT })
    expect(layer['transform-origin']).toBeUndefined()
    expect(layer.transform).toBe(
      'rotate(30deg) translate(-50%, calc(30px - 50%)) rotateX(10deg) rotateY(-20deg) translate(50%, calc(50% - 30px))'
    )
  })

  test('has no transform once it is turned off', () => {
    const { layer } = styles({ transform3d: { ...turned, backfaceVisible: false, visible: false } })
    expect(layer.transform).toBeUndefined()
    expect(layer['backface-visibility']).toBeUndefined()
  })
})

test('a shared space leaves out what CSS would flatten it for', () => {
  const { frame } = styles(
    { transform3d: turned },
    {
      opacity: 0.5,
      clipsContent: true,
      scene3d: { perspective: 400, perspectiveOrigin: LEFT, preserve3d: true, visible: true }
    }
  )
  expect(frame).toMatchObject({
    perspective: '400px',
    'perspective-origin': '0% 30px',
    'transform-style': 'preserve-3d'
  })
  expect(frame.opacity).toBeUndefined()
  expect(frame.overflow).toBeUndefined()
})
