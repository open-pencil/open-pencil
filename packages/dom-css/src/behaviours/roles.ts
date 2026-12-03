import type { ListingPart } from '@open-pencil/scene-graph/behaviours'

import type { ControlModel } from './controls'

/** What a layer below a root is to the controls in it. */
export type ControlRole =
  | { type: 'root'; control: ControlModel }
  | { type: 'part'; control: ControlModel; part: string }
  | { type: 'item'; group: ControlModel; control: ControlModel; index: number }
  /** A tab trigger; `tab` is its own control when it is an instance with the tab behaviour. */
  | { type: 'trigger'; control: ControlModel; index: number; tab?: ControlModel }
  | { type: 'panel'; control: ControlModel; index: number }
  /** An item of a select's or a menu's content; a select takes its `text` as its value. */
  | { type: 'option'; control: ControlModel; index: number; text: string }
  /**
   * A group, label, or separator of a select's or a menu's content, which chooses nothing. A
   * group names its label's `path`, which a label gives its own id.
   */
  | {
      type: 'listing'
      control: ControlModel
      part: ListingPart
      path: string
      labelledBy?: string
    }
  | { type: 'text'; control: ControlModel; valueId: string }

/**
 * Each layer's role by layer path: control roots, their parts, items of groups, tab triggers
 * and panels, a select's or a menu's items and the groups, labels, and separators among them,
 * and the text layers that become inputs. Items of a group take the item role in place of their
 * root role, since the group drives them.
 */
export function controlRoles(
  controls: ReadonlyMap<string, ControlModel>
): Map<string, ControlRole> {
  const roles = new Map<string, ControlRole>()
  for (const control of controls.values()) {
    if (!roles.has(control.path)) roles.set(control.path, { type: 'root', control })
    for (const [part, path] of Object.entries(control.parts))
      if (!roles.has(path)) roles.set(path, { type: 'part', control, part })
    for (const [valueId, text] of Object.entries(control.texts))
      roles.set(text.path, { type: 'text', control, valueId })
    for (const [index, path] of control.triggers.entries())
      roles.set(path, { type: 'trigger', control, index })
    for (const [index, path] of control.panels.entries())
      roles.set(path, { type: 'panel', control, index })
    for (const [index, option] of control.options.entries())
      roles.set(option.path, { type: 'option', control, index, text: option.text })
    for (const entry of control.listing)
      roles.set(entry.path, { type: 'listing', control, ...entry })
    for (const [index, item] of control.items.entries()) {
      // A tab stays its list's trigger, at its place among the triggers, with its own states.
      const trigger = control.kind === 'tabs' ? control.triggers.indexOf(item.path) : -1
      roles.set(
        item.path,
        trigger === -1
          ? { type: 'item', group: control, control: item, index }
          : { type: 'trigger', control, index: trigger, tab: item }
      )
    }
  }
  return roles
}

/** The group a control is an item of, if any. */
export function groupOf(
  roles: ReadonlyMap<string, ControlRole>,
  control: ControlModel
): ControlModel | undefined {
  const role = roles.get(control.path)
  return role?.type === 'item' ? role.group : undefined
}
