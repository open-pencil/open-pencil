import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import type { LinkAction, LinkNavigation } from '@open-pencil/scene-graph/interactions'
import { easingPreset } from '@open-pencil/scene-graph/variables'
import { solid } from '@open-pencil/test-support/paints'

const RED = solid(1, 0, 0)
const GREEN = solid(0, 0.8, 0)
const BLUE = solid(0, 0, 1)
const WHITE = solid(1, 1, 1)
const GRAY = solid(0.8, 0.8, 0.8)

const SIZE = { width: 200, height: 200 }

function onClick(
  graph: SceneGraph,
  layer: SceneNode,
  ...actions: SceneNode['interactions'][number]['actions']
) {
  graph.updateNode(layer.id, {
    interactions: [{ id: '5:1', trigger: { type: 'ON_CLICK' }, actions }]
  })
}

const link = (
  { id: targetId }: SceneNode,
  navigation: LinkNavigation = 'NAVIGATE',
  more: Partial<LinkAction> = {}
): LinkAction => ({ type: 'LINK', navigation, targetId, transition: null, ...more })

const linear = (style: NonNullable<LinkAction['transition']>['style']) => ({
  transition: { style, duration: 1, easing: easingPreset('LINEAR') }
})

/** Draws screens in a row, and square buttons on them. */
function screens(graph: SceneGraph, pageId: string) {
  let count = 0
  const screen = (name: string, more: Partial<SceneNode> = {}) =>
    graph.createNode('FRAME', pageId, {
      name,
      x: 120 + 260 * count++,
      y: 120,
      ...SIZE,
      fills: [WHITE],
      ...more
    })
  const box = (on: SceneNode, name: string, x: number, y: number, more: Partial<SceneNode> = {}) =>
    graph.createNode('RECTANGLE', on.id, {
      name,
      x,
      y,
      width: 40,
      height: 40,
      fills: [GRAY],
      ...more
    })
  return { screen, box }
}

/** Home leads to Details with a push and to Morph with Smart animate, and both go back. */
export function visits(graph: SceneGraph, pageId: string) {
  const { screen, box } = screens(graph, pageId)
  const [home, details, morph] = [
    screen('Home'),
    screen('Details', { fills: [RED] }),
    screen('Morph')
  ]
  onClick(graph, box(home, 'Push', 10, 10), link(details, 'NAVIGATE', linear('PUSH_FROM_RIGHT')))
  onClick(graph, box(home, 'Animate', 60, 10), link(morph, 'NAVIGATE', linear('SMART_ANIMATE')))
  box(home, 'Ball', 0, 100, { fills: [GREEN] })
  box(home, 'Going', 0, 150, { fills: [BLUE] })
  box(morph, 'Ball', 160, 100, { fills: [GREEN] })
  for (const shown of [details, morph])
    onClick(graph, box(shown, 'Back', 110, 10), { type: 'BACK' })
  return { home: home.id, details: details.id, morph: morph.id }
}

/** Home opens a menu that closes on a click outside, which opens an alert that does not. */
export function overlays(graph: SceneGraph, pageId: string) {
  const { screen, box } = screens(graph, pageId)
  const home = screen('Home')
  const menu = screen('Menu', {
    width: 100,
    height: 80,
    fills: [GREEN],
    overlay: {
      position: 'BOTTOM_CENTER',
      closesOutside: true,
      background: { r: 0, g: 0, b: 0, a: 0.25 }
    }
  })
  const alert = screen('Alert', { width: 60, height: 60, fills: [BLUE] })
  onClick(graph, box(home, 'Open', 10, 10), link(menu, 'OVERLAY'))
  onClick(graph, box(menu, 'Warn', 0, 0), link(alert, 'OVERLAY'))
  onClick(graph, box(alert, 'Close', 10, 10), { type: 'CLOSE' })
  return { home: home.id, menu: menu.id, alert: alert.id }
}

/** A feed that scrolls under tabs that stay, past a header that sticks within its section. */
export function scrolling(graph: SceneGraph, pageId: string) {
  const { screen, box } = screens(graph, pageId)
  const feed = screen('Feed', { scrollDirection: 'VERTICAL', clipsContent: true })
  const post = screen('Post')
  const section = graph.createNode('FRAME', feed.id, {
    name: 'Section',
    x: 0,
    y: 50,
    width: 200,
    height: 300,
    fills: [GRAY]
  })
  box(section, 'Header', 20, 30, { fills: [RED], scrollBehavior: 'STICKY' })
  const target = box(feed, 'Target', 0, 500, { fills: [BLUE] })
  box(feed, 'End', 0, 760)
  onClick(graph, box(section, 'Keep', 100, 100), link(post, 'NAVIGATE', { resetScroll: false }))
  const tabs = box(feed, 'Tabs', 0, 160, { fills: [GREEN], scrollBehavior: 'FIXED' })
  onClick(graph, tabs, link(target, 'SCROLL_TO'))
  onClick(graph, box(post, 'Back', 10, 10), { type: 'BACK' })
  onClick(graph, box(post, 'Home', 60, 10), link(feed))
  onClick(graph, box(post, 'Return', 110, 10), link(feed, 'NAVIGATE', { resetScroll: false }))
  onClick(graph, box(feed, 'Out', 150, 160, { scrollBehavior: 'FIXED' }), { type: 'BACK' })
  return { feed: feed.id, post: post.id }
}

/** A page taller than the window that leads to another, where the flow starts, beside a wide one. */
export function pages(graph: SceneGraph, pageId: string) {
  const { screen, box } = screens(graph, pageId)
  const wide = screen('Wide', { width: 4000 })
  const long = screen('Long', {
    x: 120,
    y: 600,
    height: 3000,
    flowStart: { name: 'Flow 1', description: '', order: 'a' }
  })
  onClick(graph, box(long, 'Next', 10, 1500), link(wide, 'NAVIGATE', { resetScroll: false }))
  onClick(graph, box(wide, 'Back', 10, 10, { width: 400, height: 150 }), { type: 'BACK' })
  return { wide: wide.id, long: long.id }
}

/** A list that scrolls, whose card grows into the one of a screen that does not. */
export function cards(graph: SceneGraph, pageId: string) {
  const { screen, box } = screens(graph, pageId)
  const list = screen('List', { scrollDirection: 'VERTICAL', clipsContent: true })
  const details = screen('Details')
  box(list, 'End', 0, 600)
  const card = box(list, 'Card', 20, 200, { fills: [RED] })
  box(details, 'Card', 0, 0, { width: 200, height: 160, fills: [RED] })
  onClick(graph, card, link(details, 'NAVIGATE', linear('SMART_ANIMATE')))
  box(list, 'Tab', 0, 150, { fills: [GREEN], scrollBehavior: 'FIXED' })
  box(details, 'Tab', 150, 150, { fills: [GREEN] })
  return { list: list.id, details: details.id }
}

/** A page taller than the window, with a link to its end, which opens a menu under itself. */
export function long(graph: SceneGraph, pageId: string) {
  const { screen, box } = screens(graph, pageId)
  const page = screen('Page', { height: 3000 })
  const menu = screen('Menu', {
    width: 100,
    height: 40,
    fills: [GREEN],
    overlay: { position: 'MANUAL', closesOutside: true, background: null }
  })
  const end = box(page, 'End', 10, 1500)
  onClick(graph, box(page, 'Down', 10, 10), link(end, 'SCROLL_TO'))
  onClick(graph, end, link(menu, 'OVERLAY', { overlayPosition: { x: 0, y: 50 } }))
  return { page: page.id }
}

/**
 * A splash that goes to Late by itself after half a second, unless left for Home before, where a
 * notice opens that does the same unless it is closed.
 */
export function splash(graph: SceneGraph, pageId: string) {
  const { screen, box } = screens(graph, pageId)
  const [start, home, late] = [screen('Splash'), screen('Home'), screen('Late')]
  const notice = screen('Notice', { width: 100, height: 100 })
  for (const { id } of [start, notice])
    graph.updateNode(id, {
      interactions: [
        { id: '6:1', trigger: { type: 'AFTER_TIMEOUT', timeout: 0.5 }, actions: [link(late)] }
      ]
    })
  onClick(graph, box(home, 'Open', 10, 10), link(notice, 'OVERLAY', linear('DISSOLVE')))
  onClick(graph, box(notice, 'Close', 10, 10), { type: 'CLOSE' })
  onClick(graph, box(start, 'Skip', 10, 10), link(home, 'NAVIGATE', linear('PUSH_FROM_RIGHT')))
  return { home: home.id }
}
