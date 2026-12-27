/**
 * Runs inside the kit's own module graph, beside its Vue, so it imports nothing else at run time:
 * the plugin in `reka.ts` passes it the parts to mark and the attributes to write.
 */
import { defineComponent, h, inject, provide, type Component, type InjectionKey } from 'vue'

import type { MarkAttributes, PartMark } from '../served/parts'

type Exports = Record<string, unknown>

/** The Reka namespace of the marked root a part renders inside, if any. */
const MARKED_ROOT: InjectionKey<string | null> = Symbol('marked-root')

/**
 * The Reka UI element a kit's variant is, such as `Switch.Root`, which a story renders without
 * knowing it: that root marks itself as one given a behaviour does, and the parts inside it
 * follow, while the primitives around it stay as they are.
 */
export const KIT_ROOT: InjectionKey<string | null> = Symbol('kit-root')

function isComponent(value: unknown): value is Component {
  return (typeof value === 'object' && value !== null) || typeof value === 'function'
}

/**
 * A Reka UI part that writes the element it is, `Switch.Thumb`, as `mark.ts` does for Radix: a
 * root writes it when the kit gives it a behaviour to bind or when it is inside a marked root of
 * its namespace, and the parts inside a marked root then follow. A use that names another element
 * keeps it. A part its control shows and hides is always mounted, so a closed one is drawn in its
 * place, hidden.
 */
function markedPart(
  namespace: string,
  part: string,
  { isRoot, reveals }: PartMark,
  original: Component,
  marks: MarkAttributes
): Component {
  const type = `${namespace}.${part}`
  return defineComponent({
    name: `Marked${namespace}${part}`,
    inheritAttrs: false,
    setup(_, { attrs, slots }) {
      const inside = inject(MARKED_ROOT, null)
      const kitRoot = inject(KIT_ROOT, null)
      const marked =
        !(marks.reka in attrs) &&
        (inside === namespace || (isRoot && (marks.behaviour in attrs || kitRoot === type)))
      if (isRoot) provide(MARKED_ROOT, marked ? namespace : null)
      return () => {
        const props: Record<string, unknown> = {}
        if (reveals === true || (reveals === 'marked' && marked)) {
          props.forceMount = true
          props[marks.revealed] = ''
        }
        Object.assign(props, attrs)
        if (marked) props[marks.reka] = type
        return h(original, props, slots)
      }
    }
  })
}

/** A portal that renders what it holds where the page writes it. */
const InPlacePortal = defineComponent({
  name: 'InPlacePortal',
  setup:
    (_, { slots }) =>
    () =>
      slots.default?.()
})

/** A modal's backdrop, which dims the page around it and is no part of the drawn modal. */
const NoBackdrop = defineComponent({ name: 'NoBackdrop', setup: () => () => null })

/**
 * Reka UI's exports with each listed part marked, as its `PartMark` says, under Reka's flat
 * names (`SwitchRoot`, `SwitchThumb`), and every portal drawing in place, without a backdrop.
 */
export function markReka(
  reka: Exports,
  parts: Record<string, Record<string, PartMark>>,
  marks: MarkAttributes
): Exports {
  const marked: Exports = {}
  // A drawn page shows an open overlay where it is opened, in the markup the page renders.
  for (const name of Object.keys(reka)) {
    if (name.endsWith('Portal') && name !== 'Portal') marked[name] = InPlacePortal
    if (name.endsWith('Overlay')) marked[name] = NoBackdrop
  }
  for (const [namespace, roots] of Object.entries(parts)) {
    for (const [part, mark] of Object.entries(roots)) {
      const name = `${namespace}${part}`
      const original = reka[name]
      if (isComponent(original)) marked[name] = markedPart(namespace, part, mark, original, marks)
    }
  }
  return marked
}
