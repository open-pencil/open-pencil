import * as v from 'valibot'

import { specBundleSchema, type SpecBundle } from './schema'
export {
  elementProps,
  instanceKey,
  pngSize,
  resolveSpecElements,
  SPEC_CLASSES,
  SPEC_ELEMENTS,
  specBundle,
  specSyntax,
  type ResolveSpecOptions
} from './tree'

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
