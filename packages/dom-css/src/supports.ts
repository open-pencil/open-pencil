import type { DesignStyleDeclaration } from './types'

/**
 * What tells a browser that draws smoothed corners: any `corner-shape` at all. A smoothed corner
 * needs a larger `border-radius` than the layer's, which a browser without `corner-shape` would
 * draw as a rounder corner, so both go behind this condition and the plain radius stays outside.
 */
export const CORNER_SHAPE_SUPPORT = '(corner-shape: round)'

const SUPPORTED = '@supports '

/**
 * The name a style holds `property` under for browsers with `corner-shape` alone. It stays in the
 * style as any property does, so variants are told apart and merged by it, until the style is
 * written: `splitSupported` gives the declarations each side of the condition.
 */
export function whenSupported(property: string): string {
  return `${SUPPORTED}${property}`
}

/** A style's declarations for every browser, and those for browsers with `corner-shape`. */
export function splitSupported(style: DesignStyleDeclaration | undefined): {
  plain: DesignStyleDeclaration
  supported: DesignStyleDeclaration
} {
  const plain: DesignStyleDeclaration = {}
  const supported: DesignStyleDeclaration = {}
  for (const [name, value] of Object.entries(style ?? {}))
    if (name.startsWith(SUPPORTED)) supported[name.slice(SUPPORTED.length)] = value
    else plain[name] = value
  return { plain, supported }
}

const CORNER_RADII = [
  'border-top-left-radius',
  'border-top-right-radius',
  'border-bottom-right-radius',
  'border-bottom-left-radius'
] as const

/** The names a style holds a layer's corners under, for every browser and behind the condition. */
export const CORNER_PROPERTIES: readonly string[] = [
  'border-radius',
  ...CORNER_RADII,
  ...['border-radius', ...CORNER_RADII, 'corner-shape'].map(whenSupported)
]

/**
 * What sets a property behind the condition back to how `drawn`, which has none of its own, draws
 * its corners: their radius, round. Undefined for a property outside the condition.
 */
export function drawnWhenSupported(
  name: string,
  drawn: DesignStyleDeclaration
): string | undefined {
  if (!name.startsWith(SUPPORTED)) return undefined
  const property = name.slice(SUPPORTED.length)
  if (property === 'corner-shape') return 'round'
  const held: Partial<DesignStyleDeclaration> = drawn
  const radius = (each: string) => held[whenSupported(each)] ?? held[each]
  const uniform = radius('border-radius')
  if (property !== 'border-radius') return radius(property) ?? uniform ?? '0px'
  return uniform ?? CORNER_RADII.map((corner) => radius(corner) ?? '0px').join(' ')
}
