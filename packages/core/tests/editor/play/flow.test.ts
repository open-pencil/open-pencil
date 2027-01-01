import { describe, expect, test } from 'bun:test'

import {
  currentVisit,
  DESIGNED_VARIANTS,
  type FlowMove,
  flowMovePosition,
  flowStartId,
  type FollowedAction,
  overlayFrame,
  overlayPlace,
  PlayFlow,
  PlayInteractions,
  playIslandRoots,
  type PlayVariants,
  screenFrames,
  startedFlow
} from '@open-pencil/core'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import type {
  InteractionTransition,
  InteractionTrigger,
  LinkAction,
  LinkNavigation,
  OverlayPosition
} from '@open-pencil/scene-graph/interactions'
import { easingPreset } from '@open-pencil/scene-graph/variables'

const LINEAR = easingPreset('LINEAR')
const moving = (style: InteractionTransition['style']): InteractionTransition => ({
  style,
  duration: 1,
  easing: LINEAR
})
const link = (
  target: SceneNode,
  navigation: LinkNavigation = 'NAVIGATE',
  more: Partial<LinkAction> = {}
): LinkAction => ({ type: 'LINK', navigation, targetId: target.id, transition: null, ...more })

function prototype() {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const frame = (name: string, more: Partial<SceneNode> = {}) =>
    graph.createNode('FRAME', pageId, { name, width: 400, height: 400, ...more })
  const [a, b, c] = [frame('A'), frame('B'), frame('C')]
  let state = startedFlow(a.id)
  const flow = new PlayFlow({
    graph: () => graph,
    read: () => state,
    write: (next) => (state = next)
  })
  const follow = (action: LinkAction, heldBy: string | null = null) =>
    flow.follow(action, { layerId: a.id, at: { x: 260, y: 210 }, heldBy })
  const name = (id: string) => graph.getNode(id)?.name
  const shown = () => name(currentVisit(state).screenId)
  const open = () => state.overlays.map(({ screenId }) => name(screenId)).join(',')
  return { graph, pageId, frame, a, b, c, flow, follow, shown, open, state: () => state }
}

describe('a flow through screens', () => {
  test('goes back through every screen visited, and stays on the first', () => {
    const { a, b, c, flow, follow, shown } = prototype()
    for (const screen of [b, c, a]) follow(link(screen))
    const back = [shown()]
    for (let times = 0; times < 4; times++) {
      flow.back()
      back.push(shown())
    }
    expect(back).toEqual(['A', 'C', 'B', 'A', 'A'])
  })

  test('goes back as it came, backwards', () => {
    const { b, flow, follow, state } = prototype()
    follow(link(b, 'NAVIGATE', { transition: moving('PUSH_FROM_RIGHT') }))
    expect(state().move).toMatchObject({ reversed: false, overlay: null })
    flow.back()
    const { move } = state()
    expect(move).toMatchObject({ reversed: true, transition: { style: 'PUSH_FROM_RIGHT' } })
    expect(move && flowMovePosition(move, 0.25)).toBeCloseTo(0.75)
    if (move) flow.settle(move.key)
    expect(state().move).toBeNull()
  })

  test('goes nowhere for a screen that is gone or a layer that is no screen', () => {
    const { graph, a, b, follow, shown } = prototype()
    follow(link(graph.createNode('FRAME', a.id, { name: 'Inside' })))
    graph.deleteNode(b.id)
    follow(link(b))
    expect(shown()).toBe('A')
  })
})

describe('overlays', () => {
  test('stack, and close from the top', () => {
    const { b, c, flow, follow, open } = prototype()
    follow(link(b, 'OVERLAY'))
    follow(link(c, 'OVERLAY'))
    expect(open()).toBe('B,C')
    flow.close()
    expect(open()).toBe('B')
    follow(link(c, 'SWAP'))
    expect(open()).toBe('C')
  })

  test('keep the screen from going back, and close when another is shown', () => {
    const { b, c, flow, follow, open, shown } = prototype()
    follow(link(b, 'OVERLAY'))
    flow.back()
    expect(open()).toBe('B')
    follow(link(c))
    expect([shown(), open()]).toEqual(['C', ''])
    flow.back()
    expect([shown(), open()]).toEqual(['A', ''])
  })

  test('close on a click outside only where the top one says so', () => {
    const { frame, b, flow, follow, open } = prototype()
    const closing = frame('Closing', {
      overlay: { position: 'CENTER', closesOutside: true, background: null }
    })
    follow(link(closing, 'OVERLAY'))
    follow(link(b, 'OVERLAY'))
    expect(flow.outside()).toBe(false)
    expect(open()).toBe('Closing,B')
    flow.close()
    expect(flow.outside()).toBe(true)
    expect(open()).toBe('')
  })

  test('opened by a hover close when it ends', () => {
    const { b, flow, follow, open } = prototype()
    follow(link(b, 'OVERLAY'), 'hover')
    follow(link(b, 'OVERLAY'), 'hover')
    expect(open()).toBe('B')
    flow.letGo('hover')
    expect(open()).toBe('')
  })

  // As Figma's player draws a 120 × 80 frame over a 400 × 400 screen (desktop 126).
  test.each<[OverlayPosition, number, number]>([
    ['CENTER', 140, 160],
    ['TOP_LEFT', 0, 0],
    ['TOP_CENTER', 140, 0],
    ['TOP_RIGHT', 280, 0],
    ['BOTTOM_LEFT', 0, 320],
    ['BOTTOM_CENTER', 140, 320],
    ['BOTTOM_RIGHT', 280, 320],
    ['MANUAL', 270, 260]
  ])('at %s open at %d, %d', (position, x, y) => {
    const place = overlayPlace(
      { position, closesOutside: false, background: null },
      { from: { x: 260, y: 210 }, offset: { x: 10, y: 50 } },
      { width: 120, height: 80 },
      { width: 400, height: 400 }
    )
    expect(place).toEqual({ x, y })
  })

  test('come from beyond the edge of the screen', () => {
    const frame = (position: number) =>
      overlayFrame(
        { ...moving('MOVE_FROM_BOTTOM') },
        position,
        { x: 140, y: 160 },
        { width: 120, height: 80 },
        { width: 400, height: 400 }
      )
    expect(frame(0)).toMatchObject({ x: 0, y: 240, opacity: 1 })
    expect(frame(1)).toMatchObject({ x: 0, y: 0, opacity: 1 })
  })
})

describe('screens that give way to others', () => {
  const at = (style: InteractionTransition['style'], position: number, reversed = false) => {
    const { b, follow, flow, state } = prototype()
    follow(link(b, 'NAVIGATE', { transition: moving(style) }))
    if (reversed) flow.back()
    const move: FlowMove | null = state().move
    if (!move) throw new Error('Nothing moves')
    return screenFrames(move, position, { width: 200, height: 300 }, { width: 700, height: 560 })
  }

  test('move as far as the larger of the two', () => {
    expect(at('PUSH_FROM_RIGHT', 0.5)).toMatchObject({ leaving: { x: -350 }, current: { x: 350 } })
  })

  test('slide over one that moves a quarter of the way and darkens', () => {
    expect(at('SLIDE_FROM_RIGHT', 1)).toMatchObject({
      leaving: { x: -175, dim: 0.5 },
      current: { x: 0, dim: 0 },
      above: 'current'
    })
  })

  test('change places when they go back', () => {
    expect(at('MOVE_FROM_RIGHT', 0.25, true)).toMatchObject({
      leaving: { x: 525 },
      current: { x: 0 },
      above: 'leaving'
    })
  })
})

describe('what a screen leads to', () => {
  const CLICK: InteractionTrigger = { type: 'ON_CLICK' }
  function screen() {
    const { graph, pageId, a, b, c } = prototype()
    const button = graph.createNode('RECTANGLE', a.id, { name: 'Button' })
    const followed: string[] = []
    const name = (action: FollowedAction) =>
      action.type === 'LINK' ? graph.getNode(action.targetId ?? '')?.name : action.type
    const player = new PlayInteractions({
      rootId: () => a.id,
      shown: () => graph,
      read: () => DESIGNED_VARIANTS,
      write: () => undefined,
      controlled: () => false,
      links: {
        graph: () => graph,
        follow: (action, path, heldBy) =>
          followed.push(`${path} ${name(action)}${heldBy ? ' held' : ''}`),
        letGo: () => followed.push('let go')
      }
    })
    const act = (trigger: InteractionTrigger, ...actions: FollowedAction[]) =>
      graph.updateNode(button.id, { interactions: [{ id: '1:1', trigger, actions }] })
    return { graph, pageId, a, b, c, button, player, act, followed }
  }

  test('of several screens is the last', () => {
    const { b, c, player, act, followed } = screen()
    act(CLICK, link(b), { type: 'CLOSE' }, link(c))
    expect(player.click(['', 'Button'])).toBe(true)
    expect(followed).toEqual(['Button CLOSE', 'Button C'])
    expect(player.click([''])).toBe(false)
    expect(player.hotspots()).toEqual(['Button'])
  })

  test('is open for as long as a hover lasts', () => {
    const { b, player, act, followed } = screen()
    act({ type: 'ON_HOVER' }, link(b, 'OVERLAY'))
    player.hover(['', 'Button'])
    player.hover([''])
    expect(followed).toEqual(['Button B held', 'let go'])
  })

  test('after a while opens once each time it is shown', () => {
    const { b, player, act, followed } = screen()
    act({ type: 'AFTER_TIMEOUT', timeout: 2 }, link(b, 'OVERLAY'))
    const waits = player.timed()
    expect(waits.map(({ delay }) => delay)).toEqual([2])
    player.due(waits)
    expect(followed).toEqual(['Button B'])
    expect(player.timed()).toEqual([])
    player.leave()
    expect(player.timed()).toHaveLength(1)
  })

  test('is followed from the layer it is on before a variant without that layer is shown', () => {
    const { graph, pageId, a, b } = screen()
    const [withNext, without] = ['With', 'Without'].map((name) =>
      graph.createNode('COMPONENT', graph.createNode('COMPONENT_SET', pageId, {}).id, { name })
    )
    graph.updateNode(without.id, { parentId: withNext.parentId })
    const next = graph.createNode('RECTANGLE', withNext.id, { name: 'Next' })
    const changes: LinkAction = { ...link(without), navigation: 'CHANGE_TO' }
    graph.updateNode(next.id, {
      interactions: [{ id: '1:1', trigger: CLICK, actions: [changes, link(b)] }]
    })
    graph.createInstance(withNext.id, a.id, { name: 'Panel' })
    let variants: PlayVariants = DESIGNED_VARIANTS
    const before: number[] = []
    const player = new PlayInteractions({
      rootId: () => a.id,
      shown: () => graph,
      read: () => variants,
      write: (next) => (variants = next),
      controlled: () => false,
      links: {
        graph: () => graph,
        follow: () => before.push(variants.instances.size),
        letGo: () => undefined
      }
    })
    player.click(['', 'Panel', 'Panel/Next'])
    expect(before).toEqual([0])
  })

  test('makes a frame live, as does one that scrolls', () => {
    const { graph, pageId, a, b, c, act } = screen()
    expect(playIslandRoots(graph, pageId)).toEqual([])
    act(CLICK, link(b))
    graph.updateNode(c.id, { scrollDirection: 'VERTICAL' })
    expect(playIslandRoots(graph, pageId)).toEqual([a.id, c.id])
    graph.deleteNode(b.id)
    expect(playIslandRoots(graph, pageId)).toEqual([c.id])
  })
})

test('a prototype starts from the selection, else a flow start however deep in sections', () => {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const outer = graph.createNode('SECTION', pageId, {})
  const inner = graph.createNode('SECTION', outer.id, {})
  const first = graph.createNode('FRAME', pageId, {})
  const start = graph.createNode('FRAME', inner.id, {
    flowStart: { name: 'Flow 1', description: '', order: 'a' }
  })
  const layer = graph.createNode('FRAME', first.id, {})
  expect(flowStartId(graph, pageId, [])).toBe(start.id)
  expect(flowStartId(graph, pageId, [layer.id])).toBe(first.id)
})
