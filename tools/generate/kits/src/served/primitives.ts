import { es } from '@open-pencil/emit'

import type { MarkAttributes, PartMark } from './parts'

/**
 * The module a kit is served in place of its primitives' package: it marks the package's parts
 * with the marker module's function, re-exports the package, and exports each marked part in place
 * of the package's own.
 */
const SERVED_MODULE = es.parseModule(`
import * as Primitives from '$module'
import { $mark } from '$marker'
const marked = $mark(Primitives, $parts, $marks)
export * from '$module'
`)
const SERVED_EXPORT = es.parseModule('export const $name = marked.$name ?? Primitives.$name')

export interface ServedModule {
  /** The package the kit imports its primitives from, such as `radix-ui`. */
  module: string
  /** The module of the function that marks them, and the function's name. */
  marker: string
  mark: string
  parts: Record<string, Record<string, PartMark>>
  marks: MarkAttributes
  /** The package's exports served marked, each in place of the package's own. */
  exports: readonly string[]
}

/** The source of the module served in place of a kit's primitives' package. */
export function servedModule(served: ServedModule): string {
  const program = es.fill(SERVED_MODULE, {
    $module: es.string(served.module),
    $marker: es.string(served.marker),
    $mark: es.identifier(served.mark),
    $parts: es.json(served.parts),
    $marks: es.json(served.marks)
  })
  const exports = served.exports.flatMap(
    (name) => es.fill(SERVED_EXPORT, { $name: es.identifier(name) }).body
  )
  return es.printModule({ ...program, body: [...program.body, ...exports] })
}
