/**
 * Draws one variant of a set from a story with Vue, as the story renders it, inside the host that
 * carries its marks (`dom/host.ts`).
 */
import { defineComponent, h, provide, type Component, type PropType } from 'vue'

import { KIT_HOST, rekaElement, type HostMarks } from '../dom/host'
import type { StoryDrawing } from '../stories'
import { KIT_ROOT } from './mark'

/**
 * Holds what a story renders for one variant, with its marks, in an element that takes no room.
 * The Reka UI element `reka` names, the control the variant is, marks itself and its parts, as a
 * root given a behaviour does.
 */
export const KitHost = defineComponent({
  name: 'KitHost',
  props: {
    marks: { type: Object as PropType<HostMarks>, required: true },
    reka: { type: String, default: undefined }
  },
  setup(props, { slots }) {
    if (props.reka) provide(KIT_ROOT, rekaElement(props.reka))
    return () =>
      h('div', { [KIT_HOST]: JSON.stringify(props.marks), style: 'display: contents' }, slots)
  }
})

/** The component a story draws with `args`: its render's, or its meta's component with them. */
export function drawStory(drawing: StoryDrawing, args: Record<string, unknown>): Component {
  if (drawing.render) return Reflect.apply(drawing.render, undefined, [args, { args }]) as Component
  const { component } = drawing
  if (!component) throw new Error(`${drawing.name} has neither a render nor a component`)
  return defineComponent({ setup: () => () => h(component as Component, args) })
}
