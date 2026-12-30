import { omit } from 'es-toolkit/object'

/** `saved` with the fields `defined` sets over it, and without those it holds as undefined. */
export function withFields(
  saved: Readonly<Record<string, unknown>> | undefined,
  defined: Readonly<Record<string, unknown>>
): Record<string, unknown> {
  const unset = Object.keys(defined).filter((key) => defined[key] === undefined)
  const set = Object.fromEntries(Object.entries(defined).filter(([, value]) => value !== undefined))
  return { ...omit(saved ?? {}, unset), ...set }
}
