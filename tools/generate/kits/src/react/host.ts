/**
 * Draws one variant of a set from a story with React, as the story renders it, inside the host
 * that carries its marks (`dom/host.ts`). Runs inside the kit's module graph, beside its React.
 */
import { createElement, type ComponentType, type ReactNode } from 'react'

import { KIT_HOST, rekaElement, type HostMarks } from '../dom/host'
import type { StoryDrawing } from '../stories'
import { KitRoot } from './mark'

/**
 * Holds what a story renders for one variant, with its marks, in an element that takes no room.
 * The Radix element `reka` names, the control the variant is, marks itself and its parts, as a
 * root given a behaviour does.
 */
export function KitHost({
  marks,
  reka,
  children
}: {
  marks: HostMarks
  reka?: string
  children?: ReactNode
}) {
  const host = createElement(
    'div',
    { [KIT_HOST]: JSON.stringify(marks), style: { display: 'contents' } },
    children
  )
  return reka ? createElement(KitRoot.Provider, { value: rekaElement(reka) }, host) : host
}

/** What a story draws with `args`: its render's element, or its meta's component with them. */
export function drawStory(drawing: StoryDrawing, args: Record<string, unknown>): ReactNode {
  if (drawing.render) return Reflect.apply(drawing.render, undefined, [args, { args }]) as ReactNode
  const { component } = drawing
  if (!component) throw new Error(`${drawing.name} has neither a render nor a component`)
  return createElement(component as ComponentType<Record<string, unknown>>, args)
}
