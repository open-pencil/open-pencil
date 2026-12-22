/**
 * Alignment values as a record is written with them. OpenPencil has no `SPACE_EVENLY`, and Figma
 * models cross-axis stretch on each child, not on the frame's `stackCounterAlignItems`.
 */
export function normalizeStackJustify(value: string | undefined): string | undefined {
  return value === 'SPACE_EVENLY' ? 'SPACE_BETWEEN' : value
}

export function normalizeStackCounterAlign(value: string | undefined): string | undefined {
  return value === 'SPACE_EVENLY' ? 'SPACE_BETWEEN' : value
}

export function normalizeStackCounterAlignItems(value: string | undefined): string | undefined {
  const normalized = normalizeStackCounterAlign(value)
  return normalized === 'STRETCH' ? 'MIN' : normalized
}

/** The alignment fields of a record, each with how its value is written. */
export const STACK_ALIGNMENT_VALUES: Readonly<
  Record<string, (value: string | undefined) => string | undefined>
> = {
  stackJustify: normalizeStackJustify,
  stackPrimaryAlignItems: normalizeStackJustify,
  stackCounterAlign: normalizeStackCounterAlign,
  stackCounterAlignItems: normalizeStackCounterAlignItems
}
