import * as v from 'valibot'

import { specBundleSchema, type SpecBundle } from './schema'

export {
  SPEC_BUNDLE_FORMAT,
  specBundleSchema,
  type SpecBundle,
  type SpecBundleTable,
  type SpecBundleValue
} from './schema'

/** The bundle a `.spec.json` file holds, or the reason it holds none. */
export function readSpecBundle(
  text: string
): { ok: true; bundle: SpecBundle } | { ok: false; error: string } {
  const result = v.safeParse(v.pipe(v.string(), v.parseJson(), specBundleSchema), text)
  if (result.success) return { ok: true, bundle: result.output }
  return { ok: false, error: v.summarize(result.issues) }
}

/**
 * The key an `::instance` block's image is kept by: its props, as Comark resolves its attributes,
 * in a stable order, so the editor that draws it and the page that shows it name it the same way.
 */
export function instanceKey(props: Record<string, unknown>): string {
  const sorted = Object.keys(props)
    .filter((key) => props[key] !== undefined)
    .sort()
    .map((key) => [key, props[key]])
  return JSON.stringify(sorted)
}
