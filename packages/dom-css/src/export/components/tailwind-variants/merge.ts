import type { PropCondition, StateUtility } from '#dom-css/behaviours/states/tailwind'
import { splitWhitespace } from '#dom-css/export/html'
import { ident, parse, walk } from 'css-tree'
import { uniqBy } from 'es-toolkit/array'
import { twMerge } from 'tailwind-variants'

/** Utilities of one slot that apply together: the rest's, one prop value's, or a compound's. */
export interface SlotBucket {
  /** The props and values that apply them; none for the rest. */
  props: readonly PropCondition[]
  utilities: StateUtility[]
}

/** The physical longhands a property sets, such as the four widths for `border-width`. */
export type Longhands = (property: string) => ReadonlySet<string>

/** A logical side, corner, or size, and the physical ones it can be in any writing direction. */
const LOGICAL: [RegExp, string[]][] = [
  [/^inset-block-start$/, ['top']],
  [/^inset-block-end$/, ['bottom']],
  [/^inset-inline-(start|end)$/, ['left', 'right']],
  [
    /^border-(start|end)-(start|end)-radius$/,
    ['top-left', 'top-right', 'bottom-left', 'bottom-right'].map(
      (corner) => `border-${corner}-radius`
    )
  ],
  [/^(min-|max-)?inline-size$/, ['$1width']],
  [/^(min-|max-)?block-size$/, ['$1height']],
  [/-block-start/, ['-top']],
  [/-block-end/, ['-bottom']],
  [/-inline-(start|end)/, ['-left', '-right']]
]

/** A longhand as the physical ones it may set: `padding-inline-start` as left and right. */
function physical(property: string): string[] {
  for (const [pattern, sides] of LOGICAL)
    if (pattern.test(property)) return sides.map((side) => property.replace(pattern, side))
  return [property]
}

/**
 * The longhands of each property from MDN's CSS data, loaded with the first Tailwind Variants
 * export rather than with the app: its table of every property is large. The import carries no
 * `type: 'json'` attribute, since Vite leaves a dynamic import with attributes unbundled, which a
 * browser cannot resolve; the package build bundles the table for Node, which requires one.
 */
export async function loadLonghands(): Promise<Longhands> {
  const { default: properties }: { default: Record<string, { computed?: unknown }> } =
    await import('mdn-data/css/properties.json')
  const found = new Map<string, ReadonlySet<string>>()
  const expand = (property: string, seen: Set<string>): string[] => {
    const computed = properties[property]?.computed
    if (seen.has(property) || !Array.isArray(computed)) return physical(property)
    seen.add(property)
    return computed.flatMap((longhand: unknown) =>
      typeof longhand === 'string' && longhand !== property ? expand(longhand, seen) : []
    )
  }
  return (property) => {
    const known = found.get(property)
    if (known) return known
    const made = new Set(expand(property, new Set()))
    found.set(property, made)
    return made
  }
}

/** The properties a utility writes, by the utility alone. */
export type Emitted = ReadonlyMap<string, ReadonlySet<string>>

/**
 * The properties each utility writes, as Tailwind compiles it: `bg-none` writes only
 * `background-image`, whatever declaration it was made from. Compiled with a spacing step and
 * the project's theme variables; a utility naming another theme key, such as `text-sm` without
 * `--text-sm`, writes nothing here.
 */
export async function emittedProperties(
  utilities: Iterable<string>,
  themeVariables: readonly string[] = []
): Promise<Emitted> {
  const { compile } = await import('tailwindcss')
  // A theme variable's value does not change what its utility writes, only that it writes one.
  const theme = ['--spacing: 1px;', ...themeVariables.map((name) => `${name}: 0;`)].join(' ')
  const compiler = await compile(`@theme { ${theme} }\n@tailwind utilities;`)
  const found = new Map<string, Set<string>>()
  walk(parse(compiler.build([...utilities])), {
    visit: 'Rule',
    enter(rule) {
      if (rule.prelude.type !== 'SelectorList' || rule.prelude.children.size !== 1) return
      const selector = rule.prelude.children.first
      if (selector?.type !== 'Selector' || selector.children.size !== 1) return
      const only = selector.children.first
      if (only?.type !== 'ClassSelector') return
      const properties = found.get(ident.decode(only.name)) ?? new Set<string>()
      found.set(ident.decode(only.name), properties)
      rule.block.children.forEach((child) => {
        if (child.type === 'Declaration' && !child.property.startsWith('--'))
          properties.add(child.property)
      })
    }
  })
  return found
}

/** The properties a utility writes: as Tailwind compiles it, else as it was made. */
const propertiesOf = (utility: StateUtility, emitted: Emitted): ReadonlySet<string> =>
  emitted.get(utility.bare) ?? new Set(utility.declarations.map(({ property }) => property))

/** Two buckets apply at once unless a prop they both test takes different values. */
const together = (a: SlotBucket, b: SlotBucket) =>
  a.props.every((left) =>
    b.props.every((right) => left.name !== right.name || left.value === right.value)
  )

/** What a utility sets: the properties it writes behind its variants. */
function target(utility: StateUtility, emitted: Emitted): string | null {
  const properties = [...propertiesOf(utility, emitted)].sort()
  return properties.length > 0 ? `${utility.prefix}[${properties.join(',')}]` : null
}

/** Which of two classes Tailwind Variants' merge keeps when the later follows the earlier. */
function merged(earlier: string, later: string) {
  const kept = splitWhitespace(twMerge([earlier, later]))
  return { earlier: kept.includes(earlier), later: kept.includes(later) }
}

/** `[display:revert]`: an arbitrary property, which the merge tells apart by property alone. */
function arbitraryProperties({ declarations, bare }: StateUtility): string[] {
  if (declarations.length === 0) return [bare]
  return declarations.map(({ property, value }) => {
    const written = value.replaceAll('_', String.raw`\_`).replaceAll(' ', '_')
    return `[${property}:${written}]`
  })
}

/** Overlapping utilities, joined so they keep or lose their props' variants together. */
class Groups {
  private parent = new Map<StateUtility, StateUtility>()
  private dirty = new Set<StateUtility>()

  root(utility: StateUtility): StateUtility {
    const parent = this.parent.get(utility)
    if (!parent || parent === utility) return utility
    const root = this.root(parent)
    this.parent.set(utility, root)
    return root
  }

  join(a: StateUtility, b: StateUtility): void {
    const [left, right] = [this.root(a), this.root(b)]
    if (left === right) return
    this.parent.set(right, left)
    if (this.dirty.delete(right)) this.dirty.add(left)
  }

  /** Marks the group as one the merge cannot resolve. */
  spoil(utility: StateUtility): void {
    this.dirty.add(this.root(utility))
  }

  spoiled(utility: StateUtility): boolean {
    return this.dirty.has(this.root(utility))
  }
}

/** Whether two utilities set any longhand both. */
function overlaps(
  earlier: StateUtility,
  later: StateUtility,
  longhands: Longhands,
  emitted: Emitted
): boolean {
  const sidesOf = (utility: StateUtility) =>
    new Set([...propertiesOf(utility, emitted)].flatMap((property) => [...longhands(property)]))
  const sides = sidesOf(later)
  return [...sidesOf(earlier)].some((side) => sides.has(side))
}

/**
 * Keeps what a slot's classes mean in Tailwind styling once Tailwind Variants merges them. Which
 * of two rules wins there comes from the variants a project defines, which may add no
 * specificity, such as a `:where()` one, so it cannot be predicted from the classes. Utilities
 * whose declarations overlap therefore keep the props they were drawn for as one group: written
 * plainly when the merge alone settles every pair, the later replacing the earlier behind the
 * same variants, and otherwise all behind their props' variants, as Tailwind styling writes them.
 * Utilities of one bucket that the merge would wrongly take for one are written by property.
 */
export function mergeLikeCascade(
  buckets: readonly SlotBucket[],
  longhands: Longhands,
  emitted: Emitted
): void {
  const groups = new Groups()
  const byProperty = new Set<string>()
  const visit = (earlier: StateUtility, later: StateUtility, sameBucket: boolean) => {
    const [from, to] = [target(earlier, emitted), target(later, emitted)]
    if (!from || !to) return
    const kept = merged(earlier.className, later.className)
    if (!overlaps(earlier, later, longhands, emitted)) {
      if (kept.earlier && kept.later) return
      if (sameBucket) {
        byProperty.add(from)
        byProperty.add(to)
        return
      }
      groups.join(earlier, later)
      groups.spoil(later)
      return
    }
    groups.join(earlier, later)
    // One bucket's utilities lose the same props, so their order between them stays.
    if (sameBucket) return
    const replaces = from === to && kept.later && !kept.earlier
    if (!replaces) groups.spoil(later)
  }
  buckets.forEach((bucket, index) => {
    for (const earlier of buckets.slice(0, index + 1)) {
      if (!together(earlier, bucket)) continue
      const same = earlier === bucket
      bucket.utilities.forEach((later, at) => {
        // Within a bucket only a utility before another is earlier: its class comes first.
        for (const left of same ? bucket.utilities.slice(0, at) : earlier.utilities)
          visit(left, later, same)
      })
    }
  })
  for (const bucket of buckets)
    bucket.utilities = uniqBy(
      bucket.utilities.map((utility) => {
        const at = target(utility, emitted)
        const bare = at && byProperty.has(at) ? arbitraryProperties(utility) : [utility.bare]
        const prefix = groups.spoiled(utility) ? utility.withProps : utility.prefix
        // One class per declaration where several fold into one, as `p-0` becomes four sides.
        return { ...utility, className: bare.map((each) => `${prefix}${each}`).join(' ') }
      }),
      // A shorthand twirl writes as several utilities is one declaration, written once.
      (utility) => utility.className
    )
}
