import { REKA_ELEMENTS, type RekaRole } from '@open-pencil/design-jsx'
import { COMPONENT_ATTRIBUTES } from '@open-pencil/dom-css/scene-graph'
import { isOverlayKind } from '@open-pencil/scene-graph/behaviours'

import { REVEALED } from '../kit'

/** The attributes a marked part writes: the element it is, and the one that opts a root in. */
export interface MarkAttributes {
  reka: string
  behaviour: string
  /** The attribute a part its control hides while closed is marked with, to keep it, hidden. */
  revealed: string
}

/**
 * How a primitive part is marked: whether it is a root, and whether its control shows and hides
 * it, everywhere or only inside a marked root, as an overlay's content is.
 */
export interface PartMark {
  isRoot: boolean
  reveals: boolean | 'marked'
}

/**
 * How a Reka element's part is marked, in Radix or in Reka UI: a root, or a part its control shows and hides, as
 * preview reveals a collapsible's content and the chosen tab's panel. An overlay's content is
 * kept closed only in a component the kit marks: elsewhere, as in shadcn's examples, a closed
 * overlay draws nothing, as on a page.
 */
function partMark(role: RekaRole, roles: Readonly<Record<string, RekaRole>>): PartMark {
  const root = roles.Root
  const overlay = root?.role === 'root' && isOverlayKind(root.kind)
  const reveals =
    (role.role === 'part' && role.part === 'content') ||
    (role.role === 'repeat' && role.container === 'panels')
  return { isRoot: role.role === 'root', reveals: reveals && overlay ? 'marked' : reveals }
}

/** Every Reka element's parts, by namespace and part name, as the kits' primitives mark them. */
export function rekaPartMarks(): Record<string, Record<string, PartMark>> {
  return Object.fromEntries(
    Object.entries(REKA_ELEMENTS).map(([name, roles]) => [
      name,
      Object.fromEntries(Object.entries(roles).map(([part, role]) => [part, partMark(role, roles)]))
    ])
  )
}

/** The attributes the import reads, as a marked part writes them. */
export const MARK_ATTRIBUTES: MarkAttributes = {
  reka: COMPONENT_ATTRIBUTES.reka,
  behaviour: COMPONENT_ATTRIBUTES.behaviour,
  revealed: REVEALED
}
