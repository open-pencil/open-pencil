import { describe, expect, test } from 'bun:test'

import type { DesignElement, DesignNode } from '@open-pencil/dom-css'
import {
  isShadowCarrier,
  sceneNodeToDesignDocument,
  SHADOW_CARRIER_ATTRIBUTE,
  type SceneGraphToDesignOptions
} from '@open-pencil/dom-css/export'
import { SceneGraph, type Effect, type SceneNode, type Stroke } from '@open-pencil/scene-graph'
import { DEFAULT_MOTION_TIMELINE } from '@open-pencil/scene-graph/motion'
import { createShaderPaint, withShaderPaints } from '@open-pencil/scene-graph/shaders'
import {
  createSlide,
  createSlideGrid,
  createSlideRow,
  defaultLayerAnimation
} from '@open-pencil/scene-graph/slides'
import { easingPreset } from '@open-pencil/scene-graph/variables'

const SHADOW_COLOR = { r: 0, g: 0, b: 0, a: 0.5 }

function shadow(radius: number, props: Partial<Effect> = {}): Effect {
  return {
    type: 'DROP_SHADOW',
    radius,
    spread: 0,
    offset: { x: 0, y: 0 },
    color: SHADOW_COLOR,
    visible: true,
    blendMode: 'NORMAL',
    ...props
  }
}

const multiply = (radius = 10) => shadow(radius, { blendMode: 'MULTIPLY' })

function element(node: DesignNode | undefined): DesignElement {
  if (node?.type !== 'element') {
    throw new Error('Expected an element')
  }
  return node
}

function exportedNode(
  graph: SceneGraph,
  id: string,
  options: SceneGraphToDesignOptions = {}
): DesignElement {
  return element(sceneNodeToDesignDocument(graph, id, options).children[0])
}

function exported(
  effects: Effect[],
  props: Partial<SceneNode> = {},
  options: SceneGraphToDesignOptions = {}
) {
  const graph = new SceneGraph()
  const node = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
    width: 40,
    height: 20,
    effects,
    ...props
  })
  return exportedNode(graph, node.id, options)
}

function stroked(align: Stroke['align'], weight = 2): Partial<SceneNode> {
  return {
    strokeWeight: weight,
    strokes: [
      {
        type: 'SOLID',
        color: { r: 0, g: 0, b: 0, a: 1 },
        weight,
        opacity: 1,
        visible: true,
        align
      }
    ]
  }
}

const PREVIEW: SceneGraphToDesignOptions = { canvasMetrics: { autoLineHeight: () => undefined } }

const carriers = (host: DesignElement) => host.children.filter(isShadowCarrier).map(element)

describe('blended drop shadows in HTML export', () => {
  test('carry a blended drop shadow on a marked element of its own that blends with the page', () => {
    const host = exported([multiply()])
    expect(host.inlineStyle?.['box-shadow']).toBeUndefined()
    expect(host.inlineStyle?.position).toBe('relative')
    expect(carriers(host).map((carrier) => [carrier.attrs, carrier.inlineStyle])).toEqual([
      [
        { 'aria-hidden': 'true', [SHADOW_CARRIER_ATTRIBUTE]: 'drop' },
        {
          position: 'absolute',
          top: '0px',
          right: '0px',
          bottom: '0px',
          left: '0px',
          'border-radius': 'inherit',
          'box-shadow': '0px 0px 8.6px 0px rgba(0, 0, 0, 0.5)',
          'mix-blend-mode': 'multiply',
          'pointer-events': 'none'
        }
      ]
    ])
  })

  test('keep a normal shadow on the element itself, as before', () => {
    const host = exported([shadow(10, { offset: { x: 1, y: 2 } })], { cornerRadius: 4 })
    expect(host.inlineStyle).toEqual({
      width: '40px',
      height: '20px',
      'box-shadow': '1px 2px 8.6px 0px rgba(0, 0, 0, 0.5)',
      'border-radius': '4px'
    })
    expect(host.children).toEqual([])
  })

  test('split normal and blended shadows, each blend on its own carrier', () => {
    const host = exported([
      shadow(10),
      shadow(20, { blendMode: 'SOFT_LIGHT', offset: { x: 0, y: 4 } })
    ])
    expect(host.inlineStyle?.['box-shadow']).toBe('0px 0px 8.6px 0px rgba(0, 0, 0, 0.5)')
    expect(
      carriers(host).map((carrier) => [
        carrier.inlineStyle?.['box-shadow'],
        carrier.inlineStyle?.['mix-blend-mode']
      ])
    ).toEqual([['0px 4px 17.2px 0px rgba(0, 0, 0, 0.5)', 'soft-light']])
  })

  test('put a normal shadow drawn over a blended one on a carrier after it, as the canvas paints', () => {
    const host = exported([multiply(), shadow(20)])
    expect(host.inlineStyle?.['box-shadow']).toBeUndefined()
    expect(
      carriers(host).map((carrier) => [
        carrier.inlineStyle?.['box-shadow'],
        carrier.inlineStyle?.['mix-blend-mode']
      ])
    ).toEqual([
      ['0px 0px 8.6px 0px rgba(0, 0, 0, 0.5)', 'multiply'],
      ['0px 0px 17.2px 0px rgba(0, 0, 0, 0.5)', undefined]
    ])
  })

  test('write no blend of the layer itself, which the export leaves out, only the shadow’s', () => {
    const host = exported([multiply()], { blendMode: 'SCREEN' })
    expect(host.inlineStyle?.['mix-blend-mode']).toBeUndefined()
    expect(carriers(host).map((carrier) => carrier.inlineStyle?.['mix-blend-mode'])).toEqual([
      'multiply'
    ])
  })

  test('cover the border box, where the element’s own shadow would start', () => {
    const host = exported([multiply()], {
      strokes: [
        {
          type: 'SOLID',
          color: { r: 0, g: 0, b: 0, a: 1 },
          weight: 2,
          opacity: 1,
          visible: true,
          align: 'INSIDE'
        }
      ]
    })
    const [carrier] = carriers(host)
    expect([
      carrier?.inlineStyle?.top,
      carrier?.inlineStyle?.right,
      carrier?.inlineStyle?.bottom,
      carrier?.inlineStyle?.left
    ]).toEqual(['-2px', '-2px', '-2px', '-2px'])
  })

  test('follow a border width a variable draws, as the border does', () => {
    const graph = new SceneGraph()
    const tokens = graph.createCollection('Tokens')
    const width = graph.createVariable('border/md', 'FLOAT', tokens.id, 2)
    const node = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
      width: 40,
      height: 20,
      effects: [multiply()],
      ...stroked('INSIDE')
    })
    graph.bindVariable(node.id, 'strokeWeight', width.id)
    const host = exportedNode(graph, node.id)
    expect(host.inlineStyle?.border).toBe('var(--border-md) solid #000000')
    expect(carriers(host).map((carrier) => carrier.inlineStyle?.top)).toEqual([
      'calc(var(--border-md) * -1)'
    ])
  })

  test('cover the box alone when a bound border width draws no stroke', () => {
    const graph = new SceneGraph()
    const tokens = graph.createCollection('Tokens')
    const width = graph.createVariable('border/md', 'FLOAT', tokens.id, 2)
    const node = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
      width: 40,
      height: 20,
      effects: [multiply()],
      strokeWeight: 2
    })
    graph.bindVariable(node.id, 'strokeWeight', width.id)
    const host = exportedNode(graph, node.id)
    expect(host.inlineStyle?.border).toBeUndefined()
    expect(carriers(host).map((carrier) => carrier.inlineStyle?.top)).toEqual(['0px'])
  })

  test('round a fractional border the carrier covers, as other lengths are', () => {
    const [carrier] = carriers(exported([multiply()], stroked('INSIDE', 4 / 3)))
    expect(carrier?.inlineStyle?.top).toBe('-1.333px')
  })

  test('in preview, cover the box an inside stroke drawn as an inset shadow leaves unbordered', () => {
    const host = exported([multiply()], stroked('INSIDE'), PREVIEW)
    expect(host.inlineStyle?.['box-shadow']).toBe('inset 0 0 0 2px #000000')
    const [carrier] = carriers(host)
    expect([
      carrier?.inlineStyle?.top,
      carrier?.inlineStyle?.right,
      carrier?.inlineStyle?.bottom,
      carrier?.inlineStyle?.left
    ]).toEqual(['0px', '0px', '0px', '0px'])
  })

  test('keep blended inner shadows on the element, under its children', () => {
    const host = exported([shadow(10, { type: 'INNER_SHADOW', blendMode: 'MULTIPLY' })])
    expect(host.inlineStyle?.['box-shadow']).toBe('inset 0px 0px 8.6px 0px rgba(0, 0, 0, 0.5)')
    expect(carriers(host)).toEqual([])
  })
})

describe('blended drop shadows a carrier cannot blend keep the plain shadow', () => {
  const PLAIN = '0px 0px 8.6px 0px rgba(0, 0, 0, 0.5)'

  test('on a clipping element, whose overflow would hide the carrier', () => {
    const host = exported([multiply()], { clipsContent: true })
    expect(host.inlineStyle?.['box-shadow']).toBe(PLAIN)
    expect(carriers(host)).toEqual([])
  })

  test('on a rotated element, whose transform keeps the blend inside it', () => {
    const host = exported([multiply()], { rotation: 15 })
    expect(host.inlineStyle?.['box-shadow']).toBe(PLAIN)
    expect(carriers(host)).toEqual([])
  })

  test('on a translucent element, whose opacity keeps the blend inside it', () => {
    const host = exported([multiply()], { opacity: 0.5 })
    expect(host.inlineStyle?.['box-shadow']).toBe(PLAIN)
    expect(carriers(host)).toEqual([])
  })

  test.each(['LAYER_BLUR', 'BACKGROUND_BLUR'] as const)(
    'on an element with a %s, whose filter keeps the blend inside it',
    (type) => {
      const host = exported([multiply(), shadow(4, { type })])
      expect(host.inlineStyle?.['box-shadow']).toBe(PLAIN)
      expect(carriers(host)).toEqual([])
    }
  )

  function nested(outerProps: Partial<SceneNode>, options: { earlierSibling?: boolean } = {}) {
    const graph = new SceneGraph()
    const outer = graph.createNode('FRAME', graph.getPages()[0].id, {
      width: 200,
      height: 100,
      fills: [],
      ...outerProps
    })
    const middle = graph.createNode('FRAME', outer.id, { width: 100, height: 60, fills: [] })
    if (options.earlierSibling) {
      graph.createNode('RECTANGLE', middle.id, { width: 40, height: 20 })
    }
    const layer = graph.createNode('RECTANGLE', middle.id, {
      width: 40,
      height: 20,
      effects: [multiply()]
    })
    return element(
      element(exportedNode(graph, outer.id).children[0]).children.find(
        (child) => child.type === 'element' && child.sourceSceneNodeId === layer.id
      )
    )
  }

  test.each<[string, Partial<SceneNode>]>([
    ['rotated', { rotation: 15 }],
    ['translucent', { opacity: 0.5 }],
    ['blurred', { effects: [shadow(4, { type: 'LAYER_BLUR' })] }]
  ])(
    'inside a %s frame further out that paints nothing under it, where the blend has nothing to show',
    (_, props) => {
      const host = nested(props)
      expect(host.inlineStyle?.['box-shadow']).toBe(PLAIN)
      expect(carriers(host)).toEqual([])
    }
  )

  test('keep the carrier inside such a frame when its fill or an earlier layer lies under it', () => {
    const filled = nested({
      rotation: 15,
      fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 1, a: 1 }, opacity: 1, visible: true }]
    })
    expect(carriers(filled)).toHaveLength(1)
    expect(carriers(nested({ rotation: 15 }, { earlierSibling: true }))).toHaveLength(1)
  })

  test('keep the carrier inside such a frame when only its inner shadow lies under it', () => {
    const inner = shadow(4, { type: 'INNER_SHADOW', spread: 30 })
    expect(carriers(nested({ rotation: 15, effects: [inner] }))).toHaveLength(1)
  })

  function isolatedRoot(rootProps: Partial<SceneNode>) {
    const graph = new SceneGraph()
    const root = graph.createNode('FRAME', graph.getPages()[0].id, {
      width: 200,
      height: 100,
      effects: [multiply()],
      ...rootProps
    })
    graph.createNode('RECTANGLE', root.id, { width: 40, height: 20, effects: [multiply()] })
    return exportedNode(graph, root.id, { ownStackingContexts: new Set([root.id]) })
  }

  test('on a root its host marks isolated, while children its fill lies under keep theirs', () => {
    const host = isolatedRoot({})
    expect(carriers(host)).toEqual([])
    expect(carriers(element(host.children[0]))).toHaveLength(1)
  })

  test('on the first child of an isolated root that paints nothing under it', () => {
    const host = isolatedRoot({ fills: [], effects: [] })
    expect(carriers(element(host.children[0]))).toEqual([])
  })

  test('under a stroke drawn outside as a shadow, which the carrier would paint over', () => {
    const host = exported([multiply()], stroked('OUTSIDE'))
    expect(host.inlineStyle?.['box-shadow']).toBe(`0 0 0 2px #000000, ${PLAIN}`)
    expect(carriers(host)).toEqual([])
  })

  test('for linear burn, whose plus-darker most browsers lack', () => {
    const host = exported([shadow(10, { blendMode: 'LINEAR_BURN' })])
    expect(host.inlineStyle?.['box-shadow']).toBe(PLAIN)
    expect(carriers(host)).toEqual([])
  })

  test('on an image, which holds no elements', () => {
    const graph = new SceneGraph()
    graph.images.set('picture', new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]))
    const node = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
      width: 40,
      height: 20,
      fills: [
        {
          type: 'IMAGE',
          imageHash: 'picture',
          color: { r: 0, g: 0, b: 0, a: 1 },
          opacity: 1,
          visible: true
        }
      ],
      effects: [multiply()]
    })
    const host = exportedNode(graph, node.id)
    expect(host.tagName).toBe('img')
    expect(host.inlineStyle?.['box-shadow']).toBe(PLAIN)
    expect(host.children).toEqual([])
  })

  test('on a shader layer, whose isolation keeps the blend inside it', () => {
    const graph = new SceneGraph()
    const { paint, shader } = createShaderPaint({ components: [{ type: 'FilmGrain' }] })
    const node = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
      width: 40,
      height: 20,
      fills: [paint],
      effects: [multiply()]
    })
    graph.updateNode(node.id, { pluginData: withShaderPaints(node, [paint], [shader]) })
    const host = exportedNode(graph, node.id)
    expect(host.inlineStyle?.isolation).toBe('isolate')
    expect(host.inlineStyle?.['box-shadow']).toBe(PLAIN)
    expect(carriers(host)).toEqual([])
  })
})

describe('paint order around a blended drop shadow', () => {
  function row() {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
      width: 200,
      height: 60,
      layoutMode: 'HORIZONTAL'
    })
    const before = graph.createNode('RECTANGLE', frame.id, { width: 40, height: 40 })
    const host = graph.createNode('FRAME', frame.id, {
      width: 40,
      height: 40,
      layoutMode: 'VERTICAL',
      effects: [multiply()]
    })
    const inside = graph.createNode('RECTANGLE', host.id, { width: 60, height: 20 })
    graph.createNode('RECTANGLE', host.id, { width: 20, height: 20, effects: [multiply()] })
    const after = graph.createNode('RECTANGLE', frame.id, { width: 40, height: 40 })
    const projected = exportedNode(graph, frame.id)
    const byId = (id: string) =>
      element(
        [projected, ...projected.children.map(element)]
          .flatMap((item) => [item, ...item.children.map(element)])
          .find((item) => item.sourceSceneNodeId === id)
      )
    return { position: (id: string) => byId(id).inlineStyle?.position, before, inside, after }
  }

  test('a later sibling and the layer’s own children paint over the shadow, in tree order', () => {
    const { position, inside, after } = row()
    expect(position(after.id)).toBe('relative')
    expect(position(inside.id)).toBe('relative')
  })

  test('an earlier sibling stays under the shadow, as it was', () => {
    const { position, before } = row()
    expect(position(before.id)).toBeUndefined()
  })

  test('what follows a frame holding the shadow, further out, paints over it too', () => {
    const graph = new SceneGraph()
    const column = graph.createNode('FRAME', graph.getPages()[0].id, {
      width: 200,
      height: 100,
      layoutMode: 'VERTICAL'
    })
    const row = graph.createNode('FRAME', column.id, {
      width: 200,
      height: 40,
      layoutMode: 'HORIZONTAL'
    })
    graph.createNode('RECTANGLE', row.id, { width: 40, height: 40, effects: [multiply()] })
    graph.createNode('RECTANGLE', column.id, { width: 200, height: 20 })
    const [holder, below] = exportedNode(graph, column.id).children.map(element)
    expect(holder?.inlineStyle?.position).toBeUndefined()
    expect(below?.inlineStyle?.position).toBe('relative')
  })
})

describe('an animated blended drop shadow', () => {
  function animated(tracks: SceneNode['keyframeTracks']) {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
      width: 200,
      height: 100,
      timeline: { ...DEFAULT_MOTION_TIMELINE, duration: 1, loop: false }
    })
    graph.createNode('RECTANGLE', frame.id, {
      width: 40,
      height: 40,
      effects: [multiply(4)],
      keyframeTracks: tracks
    })
    const document = sceneNodeToDesignDocument(graph, frame.id)
    const host = element(element(document.children[0]).children[0])
    return { host, carrier: carriers(host)[0], keyframes: document.keyframes ?? [] }
  }

  const floatTrack = (from: number, to: number) => ({
    operation: 'SET' as const,
    keyframes: [
      { time: 0, value: { type: 'FLOAT' as const, value: from }, easing: easingPreset('LINEAR') },
      { time: 1, value: { type: 'FLOAT' as const, value: to }, easing: easingPreset('LINEAR') }
    ]
  })

  test('plays its track on the carrier, which keeps the blend', () => {
    const { host, carrier, keyframes } = animated({ 'effects/0/radius': floatTrack(4, 40) })
    expect(host.inlineStyle?.animation).toBeUndefined()
    const name = carrier?.inlineStyle?.animation?.split(' ')[0] ?? ''
    expect(name).toEndWith('-shadow-1')
    const rule = keyframes.find((each) => each.startsWith(`@keyframes ${name} `))
    expect(rule).toContain('box-shadow: 0px 0px 3.44px 0px rgba(0, 0, 0, 0.5)')
    expect(rule).toContain('box-shadow: 0px 0px 34.4px 0px rgba(0, 0, 0, 0.5)')
    expect(carrier?.inlineStyle?.['mix-blend-mode']).toBe('multiply')
  })

  test.each([
    ['motion/translationX', 0, 50],
    ['opacity', 0.5, 1]
  ])(
    'keeps the plain shadow on a layer its %s track gives a stacking context',
    (address, from, to) => {
      const { host, carrier } = animated({ [address]: floatTrack(from, to) })
      expect(host.inlineStyle?.animation).toBeDefined()
      expect(host.inlineStyle?.['box-shadow']).toBe('0px 0px 3.44px 0px rgba(0, 0, 0, 0.5)')
      expect(carrier).toBeUndefined()
    }
  )

  test('keeps the plain shadow on a layer a slide build fades in', () => {
    const graph = new SceneGraph()
    const slide = createSlide(
      graph,
      createSlideRow(graph, createSlideGrid(graph, graph.getPages()[0].id).id).id
    )
    const node = graph.createNode('RECTANGLE', slide.id, {
      width: 40,
      height: 40,
      effects: [multiply(4)],
      animation: { ...defaultLayerAnimation(0), style: 'FADE', trigger: 'AFTER_PREVIOUS' }
    })
    const host = element(
      element(sceneNodeToDesignDocument(graph, slide.id).children[0]).children.find(
        (child) => child.type === 'element' && child.sourceSceneNodeId === node.id
      )
    )
    expect(host.inlineStyle?.animation).toBeDefined()
    expect(carriers(host)).toEqual([])
  })
})
