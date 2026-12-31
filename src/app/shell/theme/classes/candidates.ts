import type { ClassValue } from 'tailwind-variants'

import type { ThemeOverrides } from '@/components/ui/theming'

/**
 * Whether a class a theme names may reach the page. Tailwind turns arbitrary values into CSS as
 * written, so a class that could load something, or hide a load behind a CSS escape, is refused:
 * an imported theme must not fetch from the network.
 */
export function isSafeThemeClass(name: string): boolean {
  const lower = name.toLowerCase()
  return !lower.includes('\\') && !/(?:url|image-set|image|src|import)\(/.test(lower)
}

/** The safe classes of a class list, as one string. */
export function safeClasses(value: string): string {
  return value
    .split(/\s+/)
    .filter((name) => name && isSafeThemeClass(name))
    .join(' ')
}

function collect(value: ClassValue | Record<string, ClassValue> | undefined, into: Set<string>) {
  if (value === undefined || value === null || value === false) return
  if (typeof value === 'string') {
    for (const name of value.split(/\s+/)) if (name && isSafeThemeClass(name)) into.add(name)
  } else if (Array.isArray(value)) {
    for (const item of value) collect(item, into)
  } else if (typeof value === 'object') {
    for (const item of Object.values(value)) collect(item, into)
  }
}

/** Every class a theme's component overrides name, for building the CSS they need. */
export function themeClasses(components: ThemeOverrides | undefined): Set<string> {
  const names = new Set<string>()
  for (const override of Object.values(components ?? {})) {
    collect(override.slots, names)
    for (const values of Object.values(override.variants ?? {})) {
      collect(values as Record<string, ClassValue>, names)
    }
    for (const compound of override.compoundVariants ?? []) {
      collect((compound as { class?: ClassValue }).class, names)
    }
  }
  return names
}
