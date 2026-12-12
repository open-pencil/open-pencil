import { isEqual } from 'es-toolkit'

/** The fields one record changed, each side holding its own copy of the values. */
export interface FieldChanges<T> {
  id: string
  before: Partial<T>
  after: Partial<T>
  /** Fields a side does not have, so restoring that side removes them. */
  absent: Record<'before' | 'after', (keyof T)[]>
}

/** Compares two states of one record field by field; `null` when nothing differs. */
export function diffFields<T extends object>(
  id: string,
  previous: T,
  current: T,
  skip: ReadonlySet<keyof T> = new Set()
): FieldChanges<T> | null {
  const before: Partial<T> = {}
  const after: Partial<T> = {}
  const absent: FieldChanges<T>['absent'] = { before: [], after: [] }
  const compare = (key: keyof T) => {
    if (skip.has(key)) {
      return
    }
    const existed = Object.hasOwn(previous, key)
    const exists = Object.hasOwn(current, key)
    const same = previous[key] === current[key] || isEqual(previous[key], current[key])
    if (existed === exists && same) {
      return
    }
    before[key] = structuredClone(previous[key])
    after[key] = structuredClone(current[key])
    if (!existed) absent.before.push(key)
    if (!exists) absent.after.push(key)
  }
  for (const key of Object.keys(previous) as (keyof T)[]) {
    compare(key)
  }
  for (const key of Object.keys(current) as (keyof T)[]) {
    if (!Object.hasOwn(previous, key)) {
      compare(key)
    }
  }
  return Object.keys(after).length ? { id, before, after, absent } : null
}

/**
 * The fields `previous` and then `next` changed, as one change: each field's value before the
 * first of them that touched it, and after the last. A field the second put back as the first
 * found it is left out, and null when none is left.
 */
export function mergeFieldChanges<T>(
  previous: FieldChanges<T> | null,
  next: FieldChanges<T> | null
): FieldChanges<T> | null {
  if (!previous) return next
  if (!next) return previous
  const touchedBefore = new Set(Object.keys(previous.after))
  const touchedAfter = new Set(Object.keys(next.after))
  const before: Partial<T> = { ...next.before, ...previous.before }
  const after: Partial<T> = { ...previous.after, ...next.after }
  const absent = {
    before: [
      ...previous.absent.before,
      ...next.absent.before.filter((key) => !touchedBefore.has(String(key)))
    ],
    after: [
      ...next.absent.after,
      ...previous.absent.after.filter((key) => !touchedAfter.has(String(key)))
    ]
  }
  const unchanged = new Set(
    (Object.keys(after) as (keyof T)[]).filter(
      (key) =>
        absent.before.includes(key) === absent.after.includes(key) &&
        isEqual(before[key], after[key])
    )
  )
  if (unchanged.size === 0) return { id: previous.id, before, after, absent }
  for (const key of unchanged) {
    Reflect.deleteProperty(before, key)
    Reflect.deleteProperty(after, key)
  }
  if (Object.keys(after).length === 0) return null
  return {
    id: previous.id,
    before,
    after,
    absent: {
      before: absent.before.filter((key) => !unchanged.has(key)),
      after: absent.after.filter((key) => !unchanged.has(key))
    }
  }
}
