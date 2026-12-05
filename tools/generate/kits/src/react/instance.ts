/**
 * Runs inside the kit's module graph, as `mark.ts` does: wraps a kit component so each use of it
 * marks the instance of the page's component it is.
 */
import { createElement, forwardRef, type ElementType } from 'react'

import { VARIANT_FROM, variantName, type KitInstance } from '../kit'

/** The attributes an instance is marked with: what it is an instance of, and which variant. */
export interface InstanceAttributes {
  instance: string
  variant: string
}

/** Whether every value of a variant is fixed, rather than read from what the use renders. */
function isFixed(variant: KitInstance['variant']): variant is Record<string, string> {
  return variant !== undefined && Object.values(variant).every((value) => typeof value === 'string')
}

/**
 * The marks of a use that is `instance`: what it is an instance of, and its variant, or, where an
 * attribute of what it renders decides the variant, what to read once it has mounted.
 */
function instanceMarks(instance: KitInstance, attributes: InstanceAttributes) {
  const marks: Record<string, string> = { [attributes.instance]: instance.of }
  const { variant } = instance
  if (isFixed(variant)) marks[attributes.variant] = variantName(variant)
  else if (variant) marks[VARIANT_FROM] = JSON.stringify(variant)
  return marks
}

/**
 * `Component`, marking each use the instance `instanceOf` its props say it is; a use that is
 * none, such as a size the page's set does not draw, renders as it is.
 */
export function markInstance(
  Component: ElementType,
  instanceOf: (props: Record<string, unknown>) => KitInstance | null,
  attributes: InstanceAttributes
) {
  return forwardRef<unknown, Record<string, unknown>>((props, ref) => {
    const instance = instanceOf(props)
    const marks = instance ? instanceMarks(instance, attributes) : {}
    return createElement(Component, { ...props, ref, ...marks })
  })
}
