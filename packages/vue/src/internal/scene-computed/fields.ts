import { computed, type ComputedRef } from 'vue'

/** Reads the fields of a style one at a time, each null while there is no style. */
export function styleFields<T extends object>(style: ComputedRef<T | null>) {
  return <K extends keyof T>(key: K): ComputedRef<NonNullable<T[K]> | null> =>
    computed(() => style.value?.[key] ?? null)
}
