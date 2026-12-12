import type { NodeChange } from '@open-pencil/kiwi/fig/codec'

/** The references the reader took off records whose styles Figma deleted, by record. */
const detached = new WeakMap<NodeChange, Map<string, unknown>>()

/** Remembers the reference to a deleted style that the reader takes off `record`. */
export function rememberDetachedStyle(record: NodeChange, field: string, reference: unknown): void {
  const references = detached.get(record) ?? new Map<string, unknown>()
  references.set(field, reference)
  detached.set(record, references)
}

/** The style reference `record` saved: its own, or the deleted style's it was detached from. */
export function savedStyleReference(record: NodeChange, field: string): unknown {
  return Reflect.get(record, field) ?? detached.get(record)?.get(field)
}

/** Gives `copy` the references the reader took off `record`, which a structured clone drops. */
export function copyDetachedStyles(record: NodeChange, copy: NodeChange): void {
  const references = detached.get(record)
  if (references) detached.set(copy, new Map(references))
}
