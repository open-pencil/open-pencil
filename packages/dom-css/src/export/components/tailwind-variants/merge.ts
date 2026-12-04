import type { PropCondition, StateUtility } from '#dom-css/behaviours/states/tailwind'
import { splitWhitespace } from '#dom-css/export/html'
import { twMerge } from 'tailwind-variants'

/** Utilities of one slot that apply together: the rest's, one prop value's, or a compound's. */
export interface SlotBucket {
  /** The props and values that apply them; none for the rest. */
  props: readonly PropCondition[]
  utilities: StateUtility[]
}

/** Two buckets apply at once unless a prop they both test takes different values. */
const together = (a: SlotBucket, b: SlotBucket) =>
  a.props.every((left) =>
    b.props.every((right) => left.name !== right.name || left.value === right.value)
  )

/** What a utility sets: its declaration's property behind its variants. */
function target(utility: StateUtility): string | null {
  return utility.declaration ? `${utility.prefix}[${utility.declaration.property}]` : null
}

/**
 * Whether Tailwind Variants' merge, which every slot's classes go through, keeps what the
 * cascade means: of two utilities setting the same property behind the same variants the later
 * one, the more specific in a stylesheet, and both of any other two.
 */
function mergesAsCascade(earlier: StateUtility, later: StateUtility, same: boolean): boolean {
  const merged = splitWhitespace(twMerge([earlier.className, later.className]))
  return merged.includes(later.className) && merged.includes(earlier.className) !== same
}

/** `[display:revert]`: an arbitrary property, which the merge tells apart by property alone. */
function arbitraryProperty({ prefix, declaration }: StateUtility): string {
  if (!declaration) return ''
  const value = declaration.value.replaceAll('_', String.raw`\_`).replaceAll(' ', '_')
  return `${prefix}[${declaration.property}:${value}]`
}

/**
 * Writes as arbitrary properties the utilities whose merge would lose what the stylesheet
 * means, such as `hidden` that a prop's `[display:revert]` should override but the merge keeps
 * beside it. Every utility setting that property behind those variants is rewritten, so the
 * merge compares them by property and keeps the last.
 */
export function mergeLikeCascade(buckets: readonly SlotBucket[]): void {
  const rewritten = new Set<string>()
  buckets.forEach((bucket, index) => {
    for (const earlier of buckets.slice(0, index + 1)) {
      if (!together(earlier, bucket)) continue
      for (const left of earlier.utilities)
        for (const right of bucket.utilities) {
          if (left === right) continue
          const [from, to] = [target(left), target(right)]
          if (!from || !to || mergesAsCascade(left, right, from === to)) continue
          rewritten.add(from)
          rewritten.add(to)
        }
    }
  })
  if (rewritten.size === 0) return
  for (const bucket of buckets)
    bucket.utilities = bucket.utilities.map((utility) => {
      const at = target(utility)
      return at && rewritten.has(at)
        ? { ...utility, className: arbitraryProperty(utility) }
        : utility
    })
}
