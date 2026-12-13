/**
 * Draws one variant of a set from a story, as the story renders it, and carries the marks the
 * import reads to the elements they belong on once it has mounted: the story renders its
 * component as an app does, without knowing about the kit.
 */
import * as v from 'valibot'
import { defineComponent, h, provide, type PropType } from 'vue'

import { MARKED_ROOT } from './mark'

/** The attribute that holds a variant's marks until they are placed. */
export const KIT_HOST = 'data-kit-host'

/** Marks for the elements a selector finds in the variant: a text property's, or instances'. */
const partMarksSchema = v.object({
  selector: v.string(),
  attributes: v.record(v.string(), v.union([v.string(), v.boolean()]))
})

/** A variant's marks: on its root, which a selector names or the first element is, and its parts. */
const hostMarksSchema = v.object({
  root: v.optional(v.string()),
  attributes: v.record(v.string(), v.union([v.string(), v.boolean()])),
  parts: v.array(partMarksSchema)
})

export type HostMarks = v.InferOutput<typeof hostMarksSchema>

/**
 * Holds what a story renders for one variant, with its marks, in an element that takes no room.
 * A story that renders a Reka UI control of `reka` has its root and parts mark themselves, as a
 * root given a behaviour does.
 */
export const KitHost = defineComponent({
  name: 'KitHost',
  props: {
    marks: { type: Object as PropType<HostMarks>, required: true },
    reka: { type: String, default: undefined }
  },
  setup(props, { slots }) {
    if (props.reka) provide(MARKED_ROOT, props.reka)
    return () =>
      h('div', { [KIT_HOST]: JSON.stringify(props.marks), style: 'display: contents' }, slots)
  }
})

function setAttributes(element: Element, attributes: HostMarks['attributes']): void {
  for (const [name, value] of Object.entries(attributes)) {
    if (value === false) element.removeAttribute(name)
    else element.setAttribute(name, value === true ? '' : value)
  }
}

/** The elements `selector` names: `root` itself when it is one, else those inside it. */
const findAll = (root: Element, selector: string): Element[] =>
  root.matches(selector) ? [root] : [...root.querySelectorAll(selector)]

/**
 * Puts each hosted variant's marks on the elements they belong on and takes the host away, so the
 * variant's root is the element the story rendered.
 */
export function placeHostMarks(container: Element): void {
  for (const host of container.querySelectorAll(`[${KIT_HOST}]`)) {
    const parsed = v.safeParse(
      v.pipe(v.string(), v.parseJson(), hostMarksSchema),
      host.getAttribute(KIT_HOST)
    )
    if (!parsed.success) throw new Error('A kit variant carries marks it cannot read')
    const marks = parsed.output
    const root = marks.root ? host.querySelector(marks.root) : host.firstElementChild
    if (!root) throw new Error(`A kit variant renders no ${marks.root ?? 'element'}`)
    setAttributes(root, marks.attributes)
    for (const part of marks.parts) {
      const elements = findAll(root, part.selector)
      if (elements.length === 0) throw new Error(`A kit variant renders no ${part.selector}`)
      for (const element of elements) setAttributes(element, part.attributes)
    }
    host.replaceWith(...host.childNodes)
  }
}
