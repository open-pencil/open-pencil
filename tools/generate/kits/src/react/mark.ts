/**
 * Runs inside the kit's own module graph, beside its React, so it imports nothing else: the
 * plugin in `radix.ts` passes it the parts to mark and the attributes to write.
 */
import {
  createContext,
  createElement,
  forwardRef,
  Fragment,
  useContext,
  type ElementType,
  type ReactNode
} from 'react'

/** The attributes a marked part writes: the element it is, and the one that opts a root in. */
export interface MarkAttributes {
  reka: string
  behaviour: string
  /** The attribute a part Radix hides while closed is marked with, to keep it, hidden. */
  revealed: string
}

/**
 * How a Radix part is marked: whether it is a root, and whether its control shows and hides it,
 * everywhere or only inside a marked root, as an overlay's content is.
 */
export interface PartMark {
  isRoot: boolean
  reveals: boolean | 'marked'
}

type Props = Record<string, unknown>
type Namespace = Record<string, unknown>

/** The Radix namespace of the marked root a part renders inside, if any. */
const MarkedRoot = createContext<string | null>(null)

/**
 * A Radix part that writes the Reka UI element it is, `Switch.Thumb`. A root, a control of its
 * own such as `Switch.Root` or a group's `RadioGroup.Item`, writes it when the kit gives it a
 * behaviour to bind or when it is inside a marked root of its namespace, as a group's items are;
 * the parts inside a marked root then follow. A use may name another element of the namespace,
 * as a tab trigger drawn as a `Tabs.Tab` of its own does. The same primitives used anywhere else
 * render as they are.
 *
 * A part its control shows and hides, such as a collapsible's content or a tab's panel, is
 * always mounted, so a closed one is drawn in its place, hidden, as preview shows it once open.
 */
function markedPart(
  namespace: string,
  part: string,
  { isRoot, reveals }: PartMark,
  Original: ElementType,
  marks: MarkAttributes
) {
  const type = `${namespace}.${part}`
  return forwardRef<unknown, Props>((props, ref) => {
    const inside = useContext(MarkedRoot)
    // A use that names its element, such as a tab trigger drawn as a `Tabs.Tab`, keeps it.
    const marked =
      !(marks.reka in props) && (inside === namespace || (isRoot && marks.behaviour in props))
    const ownProps = (given: Props, ref: unknown): Props => {
      const result: Props = {}
      if (reveals === true || (reveals === 'marked' && marked)) {
        result.forceMount = true
        result[marks.revealed] = ''
      }
      Object.assign(result, given, { ref })
      if (marked) result[marks.reka] = type
      return result
    }
    const own = createElement(Original, ownProps(props, ref))
    if (!isRoot) return own
    return createElement(MarkedRoot.Provider, { value: marked ? namespace : null }, own)
  })
}

function isNamespace(value: unknown): value is Namespace {
  return typeof value === 'object' && value !== null
}

/**
 * Radix's namespaces with each listed part marked, as its `PartMark` says; namespaces Radix
 * lacks are left out.
 */
/** A portal that renders what it holds where the page writes it. */
function InPlacePortal({ children }: { children?: ReactNode }) {
  return createElement(Fragment, null, children)
}

/** A modal's backdrop, which dims the page around it and is no part of the drawn modal. */
function NoBackdrop() {
  return null
}

export function markRadix(
  radix: Record<string, unknown>,
  parts: Record<string, Record<string, PartMark>>,
  marks: MarkAttributes
): Record<string, Namespace> {
  const marked: Record<string, Namespace> = {}
  // A drawn page shows an open overlay where it is opened, in the markup the page renders.
  for (const [name, namespace] of Object.entries(radix)) {
    if (isNamespace(namespace) && 'Portal' in namespace) {
      // Under its full name too, `Dialog.DialogPortal`, as a kit may import it.
      marked[name] = { ...namespace, Portal: InPlacePortal, [`${name}Portal`]: InPlacePortal }
      if ('Overlay' in namespace) {
        marked[name] = { ...marked[name], Overlay: NoBackdrop, [`${name}Overlay`]: NoBackdrop }
      }
    }
  }
  for (const [name, roots] of Object.entries(parts)) {
    const namespace = radix[name]
    if (!isNamespace(namespace)) continue
    marked[name] = { ...namespace, ...marked[name] }
    for (const [part, mark] of Object.entries(roots)) {
      const Original = namespace[part]
      if (!Original) continue
      const own = markedPart(name, part, mark, Original as ElementType, marks)
      marked[name][part] = own
      // Radix exports each part under its full name too, `Collapsible.CollapsibleTrigger`, as
      // a kit may write it, and the root under the namespace's.
      const alias = part === 'Root' ? name : `${name}${part}`
      if (namespace[alias] === Original) marked[name][alias] = own
    }
  }
  return marked
}
