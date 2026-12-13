/**
 * A variant drawn from a story, in any renderer, carries the marks the import reads in a host
 * element until it has mounted; they then go on the elements they belong on, so a story renders
 * its component as an app does, without knowing about the kit.
 */
import * as v from 'valibot'

/** The Reka UI element a story's `reka` names: `Switch` is its `Switch.Root`. */
export const rekaElement = (reka: string) => (reka.includes('.') ? reka : `${reka}.Root`)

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
