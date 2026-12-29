import type { DocumentAssemblyOptions } from '@open-pencil/fig'

type Handler<K extends keyof DocumentAssemblyOptions> = NonNullable<DocumentAssemblyOptions[K]>

/** A saved record the reader could not apply and skipped instead of refusing the file. */
export type FigReaderDiagnostic =
  | { kind: 'property'; diagnostic: Parameters<Handler<'onUnresolvedProperty'>>[0] }
  | { kind: 'assignment'; diagnostic: Parameters<Handler<'onUnresolvedAssignment'>>[0] }
  | { kind: 'binding'; diagnostic: Parameters<Handler<'onUnresolvedBinding'>>[0] }
  | {
      kind: 'variable-expression'
      diagnostic: Parameters<Handler<'onUnsupportedVariableExpression'>>[0]
    }
  | { kind: 'component'; diagnostic: Parameters<Handler<'onMissingComponent'>>[0] }
  | { kind: 'cycle'; diagnostic: Parameters<Handler<'onCyclicComponent'>>[0] }
  | { kind: 'slot-content'; diagnostic: Parameters<Handler<'onMissingSlotContent'>>[0] }
  | { kind: 'variable-type'; diagnostic: Parameters<Handler<'onUnsupportedVariableType'>>[0] }
  | {
      kind: 'variable-override'
      diagnostic: Parameters<Handler<'onUnsupportedVariableOverride'>>[0]
    }

/** Each sink's entries, so a record reported again is not listed twice. */
const reported = new WeakMap<FigReaderDiagnostic[], Set<string>>()

/**
 * Opening a file, recovering a page, and every save read records through sessions that share
 * one sink, so the same skipped record can reach it more than once.
 */
function report(sink: FigReaderDiagnostic[], entry: FigReaderDiagnostic): void {
  let keys = reported.get(sink)
  if (!keys) {
    keys = new Set(sink.map((existing) => JSON.stringify(existing)))
    reported.set(sink, keys)
  }
  const key = JSON.stringify(entry)
  if (keys.has(key)) return
  keys.add(key)
  sink.push(entry)
}

/**
 * Figma retains override and binding records that address nodes it later deleted, and
 * instances of deleted components, and the reader has no replacement to guess at. Opening
 * a file skips those records, keeps such instances childless, and reports both, including a
 * swap whose target layer is gone. An instance whose component would contain itself is left
 * out, as Figma leaves it out, and reported. A slot whose assigned content frame is gone keeps its
 * component's content. A variable of a type OpenPencil does not model, such as PAINT, stays out
 * of the graph and in the file, and is reported, as is a value an extended collection gives its
 * library's variable, which keeps the library's value. An ambiguous address means the path is wrong,
 * not stale, and still fails.
 */
export function readerSessionOptions(sink: FigReaderDiagnostic[]): DocumentAssemblyOptions {
  return {
    derivedBounds: true,
    onUnresolvedProperty: (diagnostic) => report(sink, { kind: 'property', diagnostic }),
    onUnresolvedAssignment: (diagnostic) => report(sink, { kind: 'assignment', diagnostic }),
    onUnresolvedBinding: (diagnostic) => report(sink, { kind: 'binding', diagnostic }),
    onUnsupportedVariableExpression: (diagnostic) =>
      report(sink, { kind: 'variable-expression', diagnostic }),
    onMissingComponent: (diagnostic) => report(sink, { kind: 'component', diagnostic }),
    onCyclicComponent: (diagnostic) => report(sink, { kind: 'cycle', diagnostic }),
    onMissingSlotContent: (diagnostic) => report(sink, { kind: 'slot-content', diagnostic }),
    onUnsupportedVariableType: (resource) =>
      report(sink, { kind: 'variable-type', diagnostic: resource }),
    onUnsupportedVariableOverride: (diagnostic) =>
      report(sink, { kind: 'variable-override', diagnostic })
  }
}
