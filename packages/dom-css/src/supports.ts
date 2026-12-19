import { omit } from 'es-toolkit/object'

import type { DesignStyleDeclaration, LayerMotion } from './types'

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
 * What a corner property `drawn` leaves out takes for its corners to draw as `drawn` says, set
 * after them: one radius where `drawn` writes four, or the other way round, and behind the
 * condition the radius `drawn` gives every browser, round. Undefined for any other property, and
 * for a radius `drawn` has none of.
 */
export function drawnCorner(name: string, drawn: DesignStyleDeclaration): string | undefined {
  if (!CORNER_PROPERTIES.includes(name)) return undefined
  const behind = name.startsWith(SUPPORTED)
  const property = behind ? name.slice(SUPPORTED.length) : name
  if (property === 'corner-shape') return 'round'
  const held: Partial<DesignStyleDeclaration> = drawn
  const radius = (each: string) => (behind ? held[whenSupported(each)] : undefined) ?? held[each]
  const uniform = radius('border-radius')
  if (property !== 'border-radius')
    return radius(property) ?? uniform ?? (behind ? '0px' : undefined)
  const corners = CORNER_RADII.map(radius)
  if (uniform || (!behind && corners.every((corner) => !corner))) return uniform
  return corners.map((corner) => corner ?? '0px').join(' ')
}

/**
 * The style of an element the Motion library or an island's timeline plays. They write each value
 * on the element itself, under no condition, so a corner whose radius they move stays round, and
 * the animation the condition names is theirs to leave out.
 */
export function scriptedStyle(
  style: DesignStyleDeclaration | undefined,
  motion: Pick<LayerMotion, 'values'>
): DesignStyleDeclaration {
  const { plain } = splitSupported(style)
  if (Object.keys(motion.values).some((value) => /radius$/i.test(value))) return plain
  return omit({ ...style }, [whenSupported('animation')])
}
