import { onClickOutside, useEventListener } from '@vueuse/core'
import { FocusScope } from 'reka-ui'
import { defineComponent, h, mergeProps, ref, type PropType, type VNode } from 'vue'

import type { ControlModel, ControlRole, DesignElement } from '@open-pencil/dom-css/export'

import type { IslandRenderContext } from '#vue/canvas/islands/render'
import type { ControlState } from '#vue/canvas/islands/state'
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
    useEventListener(window, 'keydown', (event: KeyboardEvent) => {
      if (event.key === 'Escape' && props.open) props.close()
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

/** Whether an overlay is a dialog, whose content a backdrop sets apart from its frame. */
export const isDialog = (control: ControlModel) => control.kind === 'dialog'

/** The overlay's root, which closes it from outside. */
export function overlayRoot(
  island: IslandRenderContext,
  control: ControlModel,
  base: RoleContext['base']
): VNode {
  const state = stateOf(island, control)
  return h(
    OverlayRoot,
    { open: state.booleans.open ?? false, close: () => setOpen(state, false) },
    { default: () => base() }
  )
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
  const choose = () => {
    if (role.control.kind === 'select') state.texts.value = role.text
    setOpen(state, false)
  }
  return base({
    props: {
      role: role.control.kind === 'select' ? 'option' : 'menuitem',
      tabindex: -1,
      onClick: choose,
      onKeydown: (event: KeyboardEvent) => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        choose()
      }
    }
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
  if (role.part === 'trigger') {
    const off = disabled(island, control)
    const toggle = () => {
      if (!off) setOpen(state, control.kind === 'dialog' ? true : !open)
    }
    const events = hover
      ? {
          onPointerenter: () => !off && hold(state, 'pointer', true, hover),
          onPointerleave: () => hold(state, 'pointer', false, hover),
          onFocusin: () => !off && hold(state, 'focus', true, hover),
          onFocusout: () => hold(state, 'focus', false, hover)
        }
      : {
          onClick: toggle,
          onKeydown: (event: KeyboardEvent) => {
            // A trigger drawn as a frame takes Enter and Space as a button does.
            if (event.target !== event.currentTarget) return
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            toggle()
          }
        }
    // The trigger also shows the overlay's own hover, pressed, and focus states.
    return base({
      props: mergeProps(interaction(state), events, {
        // A trigger drawn as a frame takes focus as a button does, so keys reach its overlay.
        tabindex: off ? -1 : 0,
        'aria-expanded': open,
        'aria-haspopup': CONTENT_ROLES[control.kind] ?? 'dialog',
        'data-state': open ? 'open' : 'closed'
      })
    })
  }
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
    props: { ...contentProps(control), ...keptOpen(state, hover) }
  })
  // A dialog keeps focus inside it while open, as Reka's DialogContent does.
  return isDialog(control)
    ? h(FocusScope, { asChild: true, trapped: true, loop: true }, { default: () => content })
    : content
}

/** What open content tells assistive technology: its role, and a dialog's that it is modal. */
function contentProps(control: ControlModel): Record<string, unknown> {
  const props: Record<string, unknown> = { role: CONTENT_ROLES[control.kind], 'data-state': 'open' }
  if (isDialog(control)) props['aria-modal'] = true
  return props
}

/** A hover overlay's content keeps it open while the pointer is over it, then closes it. */
function keptOpen(
  state: ControlState,
  hover: { open: number; close: number } | undefined
): Record<string, unknown> {
  if (!hover) return {}
  return {
    onPointerenter: () => hold(state, 'pointer', true, { ...hover, open: 0 }),
    onPointerleave: () => hold(state, 'pointer', false, hover)
  }
}

/** Whether any dialog of the island is open, so its frame is set back behind a backdrop. */
export function dialogOpen(
  controls: Iterable<ControlModel>,
  state: IslandRenderContext['state']
): boolean {
  for (const control of controls)
    if (isDialog(control) && state.get(control.path)?.booleans.open) return true
  return false
}
