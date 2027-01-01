import type { ScrollDirection } from '@open-pencil/scene-graph/interactions'

import type { DesignElement, DesignNode, DesignStyleDeclaration } from '../types'
import { px } from './css'
import { becomeContainingBlock } from './position'

/** Marks the element a frame scrolls its layers in: the frame's own, or one inside it. */
export const SCROLLER = 'data-scroller'

const SCROLLS = { 'overscroll-behavior': 'contain', 'scrollbar-width': 'none' }

/** What makes a box scroll, by the direction its frame scrolls in. */
const SCROLLING: Record<ScrollDirection, DesignStyleDeclaration> = {
  NONE: {},
  HORIZONTAL: { ...SCROLLS, 'overflow-x': 'auto', 'overflow-y': 'hidden' },
  VERTICAL: { ...SCROLLS, 'overflow-x': 'hidden', 'overflow-y': 'auto' },
  BOTH: { ...SCROLLS, 'overflow-x': 'auto', 'overflow-y': 'auto' }
}

/** How a box lays out its children, which a scroller inside it does in its place. */
const INSIDE =
  /^(display|flex-direction|flex-wrap|justify-|align-(items|content)|(row-|column-)?gap|padding|grid-(template|auto))/

const isElement = (node: DesignNode): node is DesignElement => node.type === 'element'
const behaviorOf = (node: DesignNode) =>
  isElement(node) ? node.sourceSceneNode?.scrollBehavior : undefined
const isPlaced = (node: DesignNode): boolean =>
  isElement(node) && node.inlineStyle?.position === 'absolute'

const stylesWhere = (
  style: DesignStyleDeclaration,
  keeps: (property: string) => boolean
): DesignStyleDeclaration =>
  Object.fromEntries(Object.entries(style).filter(([property]) => keeps(property)))

/**
 * A layer its frame places by hand, kept in the flow so it can stick to the frame's top edge: its
 * margins put it where it is and take its room back, so nothing else moves.
 */
function stuck(element: DesignElement): DesignElement {
  const node = element.sourceSceneNode
  if (!node) return element
  const style = stylesWhere(
    element.inlineStyle ?? {},
    (property) => !['left', 'right', 'bottom', 'translate'].includes(property)
  )
  return {
    ...element,
    inlineStyle: {
      ...style,
      position: 'sticky',
      top: '0px',
      width: px(node.width),
      height: px(node.height),
      'flex-shrink': '0',
      'margin-top': px(node.y),
      'margin-left': px(node.x),
      'margin-bottom': px(-node.y - node.height)
    }
  }
}

/** A frame's layers with the sticky ones sticking, and what it lays them out with for that. */
function withStickyLayers(element: DesignElement): DesignElement {
  const sticky = element.children.filter((child) => behaviorOf(child) === 'STICKY')
  if (sticky.length === 0) return element
  const free = element.sourceSceneNode?.layoutMode === 'NONE'
  return {
    ...element,
    inlineStyle: free
      ? {
          ...element.inlineStyle,
          display: 'flex',
          'flex-direction': 'column',
          'align-items': 'flex-start'
        }
      : element.inlineStyle,
    children: element.children.map((child) => {
      if (!isElement(child) || behaviorOf(child) !== 'STICKY') return child
      // One taken out of auto layout has no room in it to stick from, so it scrolls.
      if (isPlaced(child)) return free ? stuck(child) : child
      return { ...child, inlineStyle: { ...child.inlineStyle, position: 'sticky', top: '0px' } }
    })
  }
}

const isFixed = (child: DesignNode) => behaviorOf(child) === 'FIXED'

/**
 * The fixed layers of a frame over those that scroll, stacked among themselves as before. One laid
 * out with the rest keeps its room there, and its place on the screen.
 */
function withFixedLayers(element: DesignElement): DesignElement {
  if (!element.children.some(isFixed)) return element
  return {
    ...element,
    inlineStyle: { ...element.inlineStyle, isolation: 'isolate' },
    children: element.children.map((child) => {
      if (!isElement(child) || !isFixed(child)) return child
      // A frame ranks its layers below their count, so this is above every one of them.
      const rank = Number(child.inlineStyle?.['z-index'] ?? 0) + element.children.length
      const style = { ...child.inlineStyle, 'z-index': String(rank) }
      if (isPlaced(child)) return { ...child, inlineStyle: style }
      const { x = 0, y = 0 } = child.sourceSceneNode ?? {}
      return { ...child, inlineStyle: { ...style, position: 'sticky', top: px(y), left: px(x) } }
    })
  }
}

/** A frame that scrolls in its own box. */
function withOwnScroller(element: DesignElement, direction: ScrollDirection): DesignElement {
  const { overflow: _, ...style } = element.inlineStyle ?? {}
  becomeContainingBlock(style)
  return {
    ...element,
    attrs: { ...element.attrs, [SCROLLER]: '' },
    inlineStyle: { ...style, ...SCROLLING[direction] },
    children: element.children
  }
}

/**
 * A frame whose layers scroll in a box inside it, under the ones that stay where they are. The box
 * takes the frame's size, or gives a frame that hugs its layers theirs.
 */
function withInnerScroller(element: DesignElement, direction: ScrollDirection): DesignElement {
  const { overflow: _, ...style } = element.inlineStyle ?? {}
  const box = stylesWhere(style, (property) => !INSIDE.test(property))
  becomeContainingBlock(box)
  const stays = (child: DesignNode) => isFixed(child) && isPlaced(child)
  const clips = direction !== 'NONE' || 'overflow' in (element.inlineStyle ?? {})
  const scroller: DesignElement = {
    type: 'element',
    tagName: 'div',
    attrs: { [SCROLLER]: '' },
    inlineStyle: {
      ...stylesWhere(style, (property) => INSIDE.test(property)),
      ...SCROLLING[direction],
      position: 'relative',
      'min-width': '0px',
      'min-height': '0px',
      'box-sizing': 'border-box'
    },
    children: element.children.filter((child) => !stays(child))
  }
  return {
    ...element,
    inlineStyle: {
      ...box,
      display: 'grid',
      'grid-template': 'minmax(0, 1fr) / minmax(0, 1fr)',
      overflow: clips ? 'clip' : 'visible'
    },
    children: [scroller, ...element.children.filter(stays)]
  }
}

/**
 * A projected screen with its frames scrolling as a prototype plays them, which a still design
 * does not say. Layers that stay where they are are drawn over the ones that scroll, and sticky
 * ones stop at the top of the frame that scrolls while their parent is in view. Every screen is
 * built alike, scrolling or not, so a layer two of them share has the same place in both.
 */
export function screenWithScrolling(screen: DesignElement): DesignElement {
  const direction = screen.sourceSceneNode?.scrollDirection ?? 'NONE'
  return withInnerScroller(withScrollingLayers(screen, direction !== 'NONE'), direction)
}

/** A layer with the frames in it scrolling; `inside` when it is in one that scrolls, or is one. */
function withScrollingLayers(element: DesignElement, inside: boolean): DesignElement {
  const children = element.children.map((child) =>
    isElement(child) ? withScrolling(child, inside) : child
  )
  const same = children.every((child, index) => child === element.children[index])
  const shown = same ? element : { ...element, children }
  return inside ? withFixedLayers(withStickyLayers(shown)) : shown
}

function withScrolling(element: DesignElement, inside: boolean): DesignElement {
  const direction = element.sourceSceneNode?.scrollDirection ?? 'NONE'
  const laid = withScrollingLayers(element, inside || direction !== 'NONE')
  if (direction !== 'NONE') {
    const layered = laid.children.some((child) => isFixed(child) && isPlaced(child))
    return layered ? withInnerScroller(laid, direction) : withOwnScroller(laid, direction)
  }
  // `hidden` would make the box what its sticky layers stick to, though it never scrolls.
  return inside && laid.inlineStyle?.overflow === 'hidden'
    ? { ...laid, inlineStyle: { ...laid.inlineStyle, overflow: 'clip' } }
    : laid
}
