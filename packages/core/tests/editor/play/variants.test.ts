import { describe, expect, test } from 'bun:test'

import {
  DESIGNED_VARIANTS,
  PlayInteractions,
  playIslandRoots,
  playStateResolver,
  variantStates,
  variantTransitions,
  type PendingChange,
  type PlayVariants
} from '@open-pencil/core'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { findLayerByPath } from '@open-pencil/scene-graph/behaviours'
import type {
  Interaction,
  InteractionTransition,
  InteractionTrigger
} from '@open-pencil/scene-graph/interactions'
import { easingPreset } from '@open-pencil/scene-graph/variables'

const HOVER: InteractionTrigger = { type: 'ON_HOVER' }
const PRESS: InteractionTrigger = { type: 'ON_PRESS' }
const CLICK: InteractionTrigger = { type: 'ON_CLICK' }
const ENTER: InteractionTrigger = { type: 'MOUSE_ENTER', delay: 0 }
const LEAVE: InteractionTrigger = { type: 'MOUSE_LEAVE', delay: 0 }
const after = (timeout: number): InteractionTrigger => ({ type: 'AFTER_TIMEOUT', timeout })
const SMART: InteractionTransition = {
  style: 'SMART_ANIMATE',
  duration: 0.3,
  easing: easingPreset('OUT_CUBIC')
}

let ids = 0
const change = (
  trigger: InteractionTrigger,
  target: SceneNode,
  transition: InteractionTransition | null = null
): Interaction => ({
  id: `5:${++ids}`,
  trigger,
  actions: [{ type: 'LINK', navigation: 'CHANGE_TO', targetId: target.id, transition }]
})

function screen() {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const frame = graph.createNode('FRAME', pageId, { name: 'Screen' })
  /** A set with a variant for each state, each holding a Dot. */
  const set = (...states: string[]) => {
    const { id } = graph.createNode('COMPONENT_SET', pageId, { name: 'Set' })
    return states.map((value) => {
      const variant = graph.createNode('COMPONENT', id, {
        name: `State=${value}`,
        componentPropertyValues: { State: value }
      })
      graph.createNode('RECTANGLE', variant.id, { name: 'Dot' })
      return variant
    })
  }
  const act = (node: SceneNode, ...interactions: Interaction[]) =>
    graph.updateNode(node.id, { interactions })
  const place = (variant: SceneNode, name: string, parentId = frame.id) => {
    const instance = graph.createInstance(variant.id, parentId, { name })
    if (!instance) throw new Error('No instance')
    return instance
  }
  /** Runs the screen as an island does; `shown` names the variant each instance shows. */
  const play = (controlled: (path: string) => boolean = () => false) => {
    let variants: PlayVariants = DESIGNED_VARIANTS
    const resolve = playStateResolver(graph, frame.id)
    const layers = () => resolve(variantStates(variants))
    const player = new PlayInteractions({
      rootId: () => frame.id,
      shown: layers,
      read: () => variants,
      write: (next) => (variants = next),
      controlled
    })
    const shown = (path: string) => {
      const shownGraph = layers()
      const instance = findLayerByPath(shownGraph, frame.id, path)
      const component = instance?.componentId ? shownGraph.getNode(instance.componentId) : undefined
      return component?.componentPropertyValues.State
    }
    const click = (...paths: string[]) => {
      player.press(paths)
      player.release(paths)
      player.click(paths)
    }
    return {
      player,
      shown,
      click,
      transitions: () => variantTransitions(layers(), frame.id, variants)
    }
  }
  return { graph, pageId, frame, set, act, place, play }
}

// Each sequence was played in Figma's prototype player (desktop 126) and gave the same variants.
describe('"Change to" interactions in preview', () => {
  test('a hover and a press last as long as they are held, the press wherever the pointer goes', () => {
    const { set, act, place, play } = screen()
    const [rest, hovered, pressed] = set('Rest', 'Hover', 'Press')
    act(rest, change(HOVER, hovered), change(PRESS, pressed))
    act(hovered, change(PRESS, pressed))
    place(rest, 'Button')
    const { player, shown } = play()
    const over = ['', 'Button', 'Button/Dot']

    player.hover(over)
    expect(shown('Button')).toBe('Hover')
    player.press(over)
    expect(shown('Button')).toBe('Press')
    player.release(over)
    expect(shown('Button')).toBe('Hover')
    player.press(over)
    player.hover([])
    expect(shown('Button')).toBe('Press')
    player.release([])
    expect(shown('Button')).toBe('Rest')
  })

  test('a click changes what the instance rests on, and the new variant shows its hover at once', () => {
    const { set, act, place, play } = screen()
    const [off, offHover, on, onHover] = set('Off', 'Off hover', 'On', 'On hover')
    act(off, change(HOVER, offHover), change(CLICK, on))
    act(offHover, change(CLICK, on))
    act(on, change(HOVER, onHover))
    act(onHover, change(CLICK, off))
    place(off, 'Toggle')
    const { player, shown, click } = play()

    player.hover(['', 'Toggle'])
    click('', 'Toggle')
    expect(shown('Toggle')).toBe('On hover')
    player.hover([''])
    expect(shown('Toggle')).toBe('On')
    player.hover(['', 'Toggle'])
    click('', 'Toggle')
    expect(shown('Toggle')).toBe('Off hover')
    player.hover([''])
    expect(shown('Toggle')).toBe('Off')
  })

  test('only the variant shown takes a click or a press, not the one under it', () => {
    const { set, act, place, play } = screen()
    const [rest, hovered, on] = set('Rest', 'Hover', 'On')
    act(rest, change(HOVER, hovered), change(CLICK, on), change(PRESS, on))
    place(rest, 'Button')
    const { player, shown, click } = play()
    player.hover(['', 'Button'])
    player.press(['', 'Button'])
    expect(shown('Button')).toBe('Hover')
    click('', 'Button')
    player.hover([''])
    expect(shown('Button')).toBe('Rest')
  })

  test('the innermost layer that takes clicks changes the instance it is in', () => {
    const { graph, set, act, place, play } = screen()
    const [closed, open, other] = set('Closed', 'Open', 'Other')
    const [dot] = graph.getChildren(closed.id)
    act(dot, change(CLICK, open))
    act(closed, change(CLICK, other))
    graph.syncInstances(closed.id)
    place(closed, 'Card')
    const inside = play()
    inside.click('', 'Card', 'Card/Dot')
    expect(inside.shown('Card')).toBe('Open')
    const beside = play()
    beside.click('', 'Card')
    expect(beside.shown('Card')).toBe('Other')
  })

  test('an instance in another keeps its own state while the outer one is hovered', () => {
    const { set, act, place, play } = screen()
    const [rest, hovered] = set('Rest', 'Hover')
    act(rest, change(HOVER, hovered))
    const [card, cardHovered] = set('Card', 'Card hover')
    act(card, change(HOVER, cardHovered))
    for (const variant of [card, cardHovered]) place(rest, 'Inner', variant.id)
    place(card, 'Outer')
    const { player, shown } = play()

    player.hover(['', 'Outer'])
    expect([shown('Outer'), shown('Outer/Inner')]).toEqual(['Card hover', 'Rest'])
    player.hover(['', 'Outer', 'Outer/Inner'])
    expect([shown('Outer'), shown('Outer/Inner')]).toEqual(['Card hover', 'Hover'])
    player.hover(['', 'Outer'])
    expect([shown('Outer'), shown('Outer/Inner')]).toEqual(['Card hover', 'Rest'])
    player.hover([''])
    expect([shown('Outer'), shown('Outer/Inner')]).toEqual(['Card', 'Rest'])
  })

  test('the pointer entering and leaving changes what the instance rests on', () => {
    const { set, act, place, play } = screen()
    const [out, inside] = set('Out', 'In')
    act(out, change(ENTER, inside))
    act(inside, change(LEAVE, out))
    place(out, 'Tile')
    const { player, shown } = play()
    player.hover(['', 'Tile'])
    expect(shown('Tile')).toBe('In')
    player.hover([''])
    expect(shown('Tile')).toBe('Out')
  })

  test('a variant that changes after a while rests on the next one, from a hover too', () => {
    const { set, act, place, play } = screen()
    const [rest, hovered, late] = set('Rest', 'Hover', 'Late')
    act(rest, change(HOVER, hovered))
    act(hovered, change(after(0.8), late))
    act(late, change(after(2), rest))
    place(rest, 'Loader')
    const { player, shown } = play()
    expect(player.timed()).toEqual([])

    player.hover(['', 'Loader'])
    const [wait] = player.timed() as [PendingChange]
    expect(wait.delay).toBe(0.8)
    player.hover([''])
    player.due([wait])
    // The pointer left before the time came.
    expect(shown('Loader')).toBe('Rest')

    player.hover(['', 'Loader'])
    player.due([wait])
    player.hover([''])
    expect(shown('Loader')).toBe('Late')
    player.due(player.timed())
    expect(shown('Loader')).toBe('Rest')
  })

  test('a change whose variant is missing leaves the next one of its interaction', () => {
    const { set, act, place, play } = screen()
    const [rest, late] = set('Rest', 'Late')
    const wait = change(after(1), late)
    const [missing] = change(after(1), { ...late, id: '9:9' }).actions
    act(rest, { ...wait, actions: [missing, ...wait.actions] })
    place(rest, 'Loader')
    const { player, shown } = play()
    player.due(player.timed())
    expect(shown('Loader')).toBe('Late')
  })

  test('a wait is over once the variant that asked for it is left', () => {
    const { set, act, place, play } = screen()
    const [rest, hovered, late] = set('Rest', 'Hover', 'Late')
    act(rest, change(HOVER, hovered))
    act(hovered, change(after(0.8), late))
    place(rest, 'Loader')
    const { player } = play()
    player.hover(['', 'Loader'])
    const [wait] = player.timed() as [PendingChange]
    expect(player.stillWaits(wait)).toBe(true)
    player.hover([''])
    expect(player.stillWaits(wait)).toBe(false)
  })

  test('a layer that is hidden waits for nothing', () => {
    const { graph, set, act, place, play } = screen()
    const [start, done] = set('Start', 'Done')
    act(start, change(after(1), done))
    const [open, closed] = set('Open', 'Closed')
    act(open, change(CLICK, closed))
    place(start, 'Loader', open.id)
    const hidden = place(start, 'Loader', closed.id)
    graph.updateNode(hidden.id, { visible: false })
    place(open, 'Panel')
    const { player, click, shown } = play()
    const [wait] = player.timed() as [PendingChange]
    expect(player.stillWaits(wait)).toBe(true)
    click('', 'Panel')
    expect(player.stillWaits(wait)).toBe(false)
    player.due([wait])
    expect(shown('Panel/Loader')).toBe('Start')
  })

  test('a change stays with its set when what holds the instance puts another there', () => {
    const { graph, set, act, place, play } = screen()
    const [innerRest, innerOn] = set('Rest', 'On')
    const [other] = set('Other')
    act(innerRest, change(CLICK, innerOn))
    const [first, second] = set('First', 'Second')
    place(innerRest, 'Inner', first.id)
    place(other, 'Inner', second.id)
    const outer = place(first, 'Outer')
    act(first, change(LEAVE, second))
    graph.syncInstances(first.id)
    expect(graph.getChildren(outer.id).map(({ name }) => name)).toContain('Inner')
    const { player, click, shown } = play()
    player.hover(['', 'Outer', 'Outer/Inner'])
    click('', 'Outer', 'Outer/Inner')
    expect(shown('Outer/Inner')).toBe('On')
    player.hover([''])
    expect(shown('Outer')).toBe('Second')
    expect(shown('Outer/Inner')).toBe('Other')
  })

  test('a behaviour keeps the variant of its own control', () => {
    const { set, act, place, play } = screen()
    const [off, on] = set('Off', 'On')
    act(off, change(CLICK, on))
    place(off, 'Switch')
    const { click, shown } = play((path) => path === 'Switch')
    click('', 'Switch')
    expect(shown('Switch')).toBe('Off')
  })

  test('a smart animate plays there and back, and an instant change plays nothing', () => {
    const { set, act, place, play } = screen()
    const [rest, hovered, on] = set('Rest', 'Hover', 'On')
    act(rest, change(HOVER, hovered, SMART))
    act(hovered, change(CLICK, on))
    place(rest, 'Button')
    const { player, click, transitions } = play()
    const smart = { duration: SMART.duration, easing: SMART.easing }
    player.hover(['', 'Button'])
    expect([...transitions()]).toEqual([['Button', smart]])
    player.hover([''])
    expect([...transitions()]).toEqual([['Button', smart]])
    player.hover(['', 'Button'])
    click('', 'Button')
    expect([...transitions()]).toEqual([['Button', null]])
  })

  test('make the layer holding the instance an island, and nothing else', () => {
    const { graph, pageId, frame, set, act, place } = screen()
    const [off, on] = set('Off', 'On')
    place(off, 'Toggle')
    const link = change(CLICK, on)
    graph.createNode('FRAME', pageId, { name: 'No instance', interactions: [link] })
    expect(playIslandRoots(graph, pageId)).toEqual([])
    act(off, link)
    graph.syncInstances(off.id)
    expect(playIslandRoots(graph, pageId)).toEqual([frame.id])
  })
})

test('a screen that goes lets go only of what was held on it', () => {
  const { graph, frame, set, act, place } = screen()
  const [off, on] = set('Off', 'On')
  act(off, change(HOVER, on))
  place(off, 'Button')
  let variants: PlayVariants = DESIGNED_VARIANTS
  const resolve = playStateResolver(graph, frame.id)
  const player = () =>
    new PlayInteractions({
      rootId: () => frame.id,
      shown: () => resolve(variantStates(variants)),
      read: () => variants,
      write: (next) => (variants = next),
      controlled: () => false
    })
  const [leaving, coming] = [player(), player()]
  coming.hover(['', 'Button'])
  leaving.leave()
  expect(variants.instances.get('Button')?.hovered?.componentId).toBe(on.id)
  coming.leave()
  expect(variants.instances.get('Button')?.hovered).toBeNull()
})
