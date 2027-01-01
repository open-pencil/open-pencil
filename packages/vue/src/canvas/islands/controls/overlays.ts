import { onClickOutside, useEventListener } from '@vueuse/core'
import { FocusScope } from 'reka-ui'
import { defineComponent, h, mergeProps, nextTick, ref, type PropType, type VNode } from 'vue'

import type { ControlModel, ControlRole, DesignElement } from '@open-pencil/dom-css/export'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { findLayerByPath, isWithinLayer } from '@open-pencil/scene-graph/behaviours'

import type { IslandRenderContext } from '#vue/canvas/islands/render'
import type { ControlState } from '#vue/canvas/islands/state'
import { useActiveWindow } from '#vue/lifecycle/active-window'
import { useOverlayOpen } from '#vue/lifecycle/overlays'

import { disabled, interaction, stateOf, type RoleContext } from './shared'

/** The overlays that open while the pointer is over their trigger, or it has focus. */
const HOVER_DELAYS: Partial<Record<ControlModel['kind'], { open: number; close: number }>> = {
  tooltip: { open: 300, close: 0 },
  // A hover card stays a moment, so the pointer can move into it.
  hoverCard: { open: 500, close: 200 }
}

/** The role each overlay's content has for assistive technology, after Reka's. */
const CONTENT_ROLES: Partial<Record<ControlModel['kind'], string>> = {
  tooltip: 'tooltip',
  dropdownMenu: 'menu',
  select: 'listbox',
  dialog: 'dialog'
}

/** The backdrop a dialog lays over its island while open, and the layer its content takes above it. */
export const DIALOG_BACKDROP = { background: 'rgb(0 0 0 / 0.5)', zIndex: '1' } as const
const ABOVE_BACKDROP = '2'

/** Each hover overlay's pending open or close, by its control's state. */
const pending = new WeakMap<ControlState, ReturnType<typeof setTimeout>>()

function setOpen(state: ControlState, open: boolean, delay = 0): void {
  clearTimeout(pending.get(state))
  pending.delete(state)
  if (delay === 0) {
    state.booleans.open = open
    return
  }
  pending.set(
    state,
    setTimeout(() => (state.booleans.open = open), delay)
  )
}

/**
 * Where a hover overlay's pointer and focus are, by its control's state: it stays open while
 * either is on its trigger or content, so a tooltip focus opened outlasts the pointer leaving.
 */
const held = new WeakMap<ControlState, { pointer: boolean; focus: boolean }>()

function holdOf(state: ControlState): { pointer: boolean; focus: boolean } {
  const hold = held.get(state) ?? { pointer: false, focus: false }
  held.set(state, hold)
  return hold
}

/** The overlay a layer is in, whose trigger and content share its pointer and focus holds. */
const OVERLAY = '[data-island-overlay]'
/** A menu's or select's items, which the arrow keys move focus among. */
const OPTION = '[data-island-option]'

/** What takes focus in a trigger frame that holds a control. */
const FOCUSABLE = 'button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])'

/** An overlay's trigger, which focus goes back to when its content closes around it. */
const TRIGGER = '[aria-haspopup]'

/** The element focused in the island's shadow root, or the document, that `layer` is in. */
function focusedNear(layer: Element): Element | null {
  const root = layer.getRootNode()
  return root instanceof ShadowRoot || root instanceof Document ? root.activeElement : null
}

/** Give focus back to the overlay's trigger, if it was in the content that is closing. */
function refocusTrigger(overlay: Element | null | undefined): void {
  const active = overlay && focusedNear(overlay)
  if (!overlay || !active || !overlay.contains(active)) return
  const trigger = overlay.querySelector<HTMLElement>(TRIGGER)
  // A trigger frame that holds a control, such as a Button, leaves focus to it.
  const focusable = trigger?.matches('[tabindex]')
    ? trigger
    : trigger?.querySelector<HTMLElement>(FOCUSABLE)
  focusable?.focus()
}

/** Whether focus leaving `event`'s layer stays in the same overlay, as from trigger to content. */
function focusStaysIn(event: FocusEvent): boolean {
  const from = event.currentTarget instanceof Element ? event.currentTarget.closest(OVERLAY) : null
  return event.relatedTarget instanceof Node && !!from?.contains(event.relatedTarget)
}

/** Hold or release a hover overlay by pointer or focus, closing it once neither holds it. */
function hold(
  state: ControlState,
  by: 'pointer' | 'focus',
  on: boolean,
  delays: { open: number; close: number }
): void {
  const current = holdOf(state)
  current[by] = on
  if (on) setOpen(state, true, by === 'pointer' ? delays.open : 0)
  else if (!current.pointer && !current.focus) setOpen(state, false, delays.close)
}

/**
 * An overlay's root: closes it on Escape and on a press outside it, its trigger and content
 * included, while it is open. It renders nothing of its own, so the layout stays as designed.
 */
const OverlayRoot = defineComponent({
  props: {
    open: { type: Boolean, required: true },
    close: { type: Function as PropType<() => void>, required: true }
  },
  setup(props, { slots }) {
    const element = ref<HTMLElement | null>(null)
    onClickOutside(element, () => {
      if (props.open) props.close()
    })
    // While open, the overlay holds the editor's keys, so Escape closes it rather than leaving
    // preview, wherever focus is: a tooltip the pointer opened never took it.
    useOverlayOpen(() => props.open)
    const activeWindow = useActiveWindow()
    useEventListener(activeWindow, 'keydown', (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !props.open) return
      // An overlay open inside this one, such as a select in a dialog, closes first, alone.
      if (element.value?.querySelector(`${OVERLAY}[data-state="open"]`)) return
      refocusTrigger(element.value)
      props.close()
    })
    // Marked while open, so the editor's shortcuts leave the keys pressed in it to it.
    return () =>
      h(
        'div',
        {
          ref: element,
          style: { display: 'contents' },
          'data-island-overlay': '',
          'data-state': props.open ? 'open' : 'closed'
        },
        slots.default?.()
      )
  }
})

/** Whether a layer holds another control, such as a Button in a trigger frame. */
function holdsControl(island: IslandRenderContext, path: string): boolean {
  for (const [layer, role] of island.roles)
    if (role.type === 'root' && layer !== path && isWithinLayer(layer, path)) return true
  return false
}

/** Whether an overlay lists items to choose, which the arrows open it on and move among. */
const listsOptions = (control: ControlModel) =>
  control.kind === 'select' || control.kind === 'dropdownMenu'

/** Whether an overlay is a dialog, whose content a backdrop sets apart from its frame. */
export const isDialog = (control: ControlModel) => control.kind === 'dialog'

/**
 * Whether a control's layer is shown in the island's current layers: there, and neither it nor
 * a layer around it hidden, as a dialog in a popover's content is while the popover is closed.
 */
function shown(graph: SceneGraph, rootId: string, path: string): boolean {
  let layer = findLayerByPath(graph, rootId, path)
  while (layer && layer.id !== rootId) {
    if (!layer.visible) return false
    layer = layer.parentId ? graph.getNode(layer.parentId) : undefined
  }
  return !!layer
}

/** The overlay's root, which closes it from outside. */
export function overlayRoot(
  island: IslandRenderContext,
  control: ControlModel,
  base: RoleContext['base']
): VNode {
  const state = stateOf(island, control)
  // One in hidden content, as in a closed popover's, holds no keys while it is not shown.
  const open = (state.booleans.open ?? false) && shown(island.graph, island.rootId, control.path)
  return h(OverlayRoot, { open, close: () => setOpen(state, false) }, { default: () => base() })
}

/**
 * One of a menu's or a select's items: choosing it closes the overlay, and a select takes its
 * words as its value. Other layers of the content, such as a heading, choose nothing.
 */
export function overlayOption(
  island: IslandRenderContext,
  role: Extract<ControlRole, { type: 'option' }>,
  base: RoleContext['base']
): VNode {
  const state = stateOf(island, role.control)
  const choose = (event: Event) => {
    if (role.control.kind === 'select') state.texts.value = role.text
    if (event.currentTarget instanceof Element) refocusTrigger(event.currentTarget.closest(OVERLAY))
    setOpen(state, false)
  }
  return base({
    props: {
      role: role.control.kind === 'select' ? 'option' : 'menuitem',
      tabindex: -1,
      'data-island-option': '',
      onClick: choose,
      onKeydown: (event: KeyboardEvent) => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        choose(event)
      }
    }
  })
}

/**
 * A group, label, or separator of a menu's or a select's content, as Reka renders them: none
 * takes focus or chooses anything. A separator is one to assistive technology, and a group is
 * named by its label.
 */
export function overlayListing(
  role: Extract<ControlRole, { type: 'listing' }>,
  base: RoleContext['base']
): VNode {
  if (role.part === 'separator')
    return base({ props: { role: 'separator', 'aria-orientation': 'horizontal' } })
  if (role.part === 'label') return base({ props: { id: overlayPartId(role.control, role.path) } })
  return base({
    props: {
      role: 'group',
      'aria-labelledby': role.labelledBy && overlayPartId(role.control, role.labelledBy)
    }
  })
}

/**
 * An overlay's trigger: it opens the content on a press, or while hovered or focused for a
 * tooltip and a hover card.
 */
function overlayTrigger(
  island: IslandRenderContext,
  control: ControlModel,
  base: RoleContext['base']
): VNode {
  const state = stateOf(island, control)
  const open = state.booleans.open ?? false
  const hover = HOVER_DELAYS[control.kind]
  const off = disabled(island, control)
  const toggle = () => {
    if (!off) setOpen(state, control.kind === 'dialog' ? true : !open)
  }
  const events = hover
    ? {
        onPointerenter: () => !off && hold(state, 'pointer', true, hover),
        onPointerleave: () => hold(state, 'pointer', false, hover),
        onFocusin: () => !off && hold(state, 'focus', true, hover),
        onFocusout: (event: FocusEvent) =>
          !focusStaysIn(event) && hold(state, 'focus', false, hover)
      }
    : {
        onClick: toggle,
        onKeydown: (event: KeyboardEvent) => {
          // A trigger drawn as a frame takes Enter and Space as a button does; a control it
          // holds clicks for itself. A menu's or a select's arrows open it on its first item,
          // as Reka's do, from the trigger or the control in it.
          if (off) return
          const arrow =
            listsOptions(control) && (event.key === 'ArrowDown' || event.key === 'ArrowUp')
          const press =
            event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')
          if (!press && !arrow) return
          event.preventDefault()
          const overlay =
            event.currentTarget instanceof Element ? event.currentTarget.closest(OVERLAY) : null
          if (arrow) setOpen(state, true)
          else toggle()
          if (state.booleans.open) void nextTick(() => focusOption(overlay, 'first'))
        }
      }
  // The trigger also shows the overlay's own hover, pressed, and focus states.
  // A trigger drawn as a frame is a button, taking focus so keys reach its overlay; one that
  // holds a control, such as a Button, leaves focus and the button's role to it.
  const frame = holdsControl(island, control.parts.trigger)
    ? {}
    : { tabindex: off ? -1 : 0, role: 'button' }
  return base({
    props: mergeProps(interaction(state), events, {
      ...frame,
      'aria-expanded': open,
      // An open tooltip describes its trigger.
      'aria-describedby':
        open && control.kind === 'tooltip' ? overlayPartId(control, 'content') : undefined,
      'aria-haspopup': CONTENT_ROLES[control.kind] ?? 'dialog',
      'data-state': open ? 'open' : 'closed'
    })
  })
}

/**
 * An overlay's trigger and content. The trigger opens the content on a press, or while hovered
 * or focused for a tooltip and a hover card.
 */
export function overlayPart(
  island: IslandRenderContext,
  role: Extract<ControlRole, { type: 'part' }>,
  element: DesignElement,
  base: RoleContext['base']
): VNode {
  const { control } = role
  const state = stateOf(island, control)
  const open = state.booleans.open ?? false
  const hover = HOVER_DELAYS[control.kind]
  if (role.part === 'trigger') return overlayTrigger(island, control, base)
  if (role.part === 'title' || role.part === 'description')
    return base({ props: { id: overlayPartId(control, role.part) } })
  if (role.part !== 'content') return base()
  // Preview reveals the content the design hides, so it is shown only while open.
  if (!open) return base({ style: { display: 'none' } })
  // Above the backdrop, placed where it is drawn: a layer the design leaves in flow takes a
  // position only so it can be raised.
  const placed = (element.inlineStyle?.position ?? element.computedStyle?.position) !== undefined
  const raised: Record<string, string> = placed
    ? { zIndex: ABOVE_BACKDROP }
    : { zIndex: ABOVE_BACKDROP, position: 'relative' }
  const content = base({
    style: isDialog(control) ? raised : {},
    props: {
      ...contentProps(control),
      ...keptOpen(state, hover),
      onKeydown: listsOptions(control) ? moveAmongOptions : undefined
    }
  })
  // A dialog keeps focus inside it while open, as Reka's DialogContent does.
  return isDialog(control)
    ? h(FocusScope, { asChild: true, trapped: true, loop: true }, { default: () => content })
    : content
}

/** Focus the overlay's first or last item, or the one before or after the focused one. */
function focusOption(overlay: Element | null, to: 'first' | 'last' | 1 | -1): void {
  const options = [...(overlay?.querySelectorAll<HTMLElement>(OPTION) ?? [])]
  if (options.length === 0) return
  const focused = options.findIndex((option) => option === focusedNear(option))
  const index = {
    first: 0,
    last: options.length - 1,
    // Arrows step from the focused item, or start at the first while none has focus.
    step: focused === -1 ? 0 : (focused + Number(to) + options.length) % options.length
  }[typeof to === 'number' ? 'step' : to]
  options[index]?.focus()
}

/** The arrows, Home, and End move focus among a menu's or a select's items, as Reka's do. */
function moveAmongOptions(event: KeyboardEvent): void {
  // A field in the list, such as a filter, keeps its keys for its caret.
  if (
    event.target instanceof HTMLElement &&
    event.target.closest('input, textarea, [contenteditable]')
  )
    return
  const moves: Partial<Record<string, 'first' | 'last' | 1 | -1>> = {
    ArrowDown: 1,
    ArrowUp: -1,
    Home: 'first',
    End: 'last'
  }
  const to = moves[event.key]
  if (to === undefined || !(event.currentTarget instanceof Element)) return
  event.preventDefault()
  focusOption(event.currentTarget.closest(OVERLAY), to)
}

/**
 * The id a dialog's title or description part, or a menu's label by its layer path, takes, so
 * the dialog or the label's group can name it. Ids name no spaces, which separate references.
 */
export function overlayPartId(control: ControlModel, part: string): string {
  return `island-${control.path}-${part}`.replaceAll(/\s+/g, '-')
}

/**
 * What open content tells assistive technology: its role, a tooltip's id its trigger is
 * described by, and a dialog's that it is modal and named and described by its title and
 * description, when it has them.
 */
function contentProps(control: ControlModel): Record<string, unknown> {
  const props: Record<string, unknown> = { role: CONTENT_ROLES[control.kind], 'data-state': 'open' }
  if (control.kind === 'tooltip') props.id = overlayPartId(control, 'content')
  if (!isDialog(control)) return props
  props['aria-modal'] = true
  if (control.parts.title) props['aria-labelledby'] = overlayPartId(control, 'title')
  if (control.parts.description) props['aria-describedby'] = overlayPartId(control, 'description')
  return props
}

/** A hover overlay's content keeps it open while the pointer is over it, then closes it. */
function keptOpen(
  state: ControlState,
  hover: { open: number; close: number } | undefined
): Record<string, unknown> {
  if (!hover) return {}
  // Focus in the content holds a hover card open too, as for a link tabbed to in it.
  return {
    onPointerenter: () => hold(state, 'pointer', true, { ...hover, open: 0 }),
    onPointerleave: () => hold(state, 'pointer', false, hover),
    onFocusin: () => hold(state, 'focus', true, { ...hover, open: 0 }),
    onFocusout: (event: FocusEvent) => !focusStaysIn(event) && hold(state, 'focus', false, hover)
  }
}

/**
 * Whether any dialog the island shows is open, so its frame is set back behind a backdrop. A
 * dialog in the content of a closed overlay keeps its state but is not shown, so it lays none.
 */
export function dialogOpen(
  controls: Iterable<ControlModel>,
  state: IslandRenderContext['state'],
  layers: { graph: SceneGraph; rootId: string }
): boolean {
  for (const control of controls)
    if (
      isDialog(control) &&
      state.get(control.path)?.booleans.open &&
      shown(layers.graph, layers.rootId, control.path)
    )
      return true
  return false
}
