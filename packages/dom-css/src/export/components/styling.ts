import { layerClassNames } from '#dom-css/behaviours/states/names'
import { stateTailwindClasses } from '#dom-css/behaviours/states/tailwind'

import type { ComponentGeneratorOptions, ComponentModel } from './model'
import { shaderElements } from './shaders'

/**
 * How a generated component is styled: a stylesheet, Tailwind utilities in its markup, or
 * Tailwind utilities chosen by its variant props with Tailwind Variants. Markup without
 * components, such as HTML, has no props to choose by and takes plain utilities for the last.
 */
export const COMPONENT_STYLINGS = ['css', 'tailwind', 'tailwind-variants'] as const
export type ComponentStyling = (typeof COMPONENT_STYLINGS)[number]

/** Where a layer's shader plays: filling the layer, beneath its content, inside its corners. */
export const SHADER_UTILITIES =
  'pointer-events-none absolute inset-0 -z-10 rounded-[inherit] [corner-shape:inherit]'

/**
 * The class each of a component's readable class names stands for. Styled with a stylesheet, a
 * class is itself; with Tailwind it is the layer's utilities, its states behind their variants,
 * and a shader canvas's placement.
 */
export function componentClasses(
  component: ComponentModel,
  { styling = 'css', themeVariables }: ComponentGeneratorOptions
): (className: string) => string {
  if (styling === 'css') return (className) => className
  const readable = layerClassNames(component.styles)
  const utilities = stateTailwindClasses(component.styles, { themeVariables })
  const byClass = new Map<string, string>()
  for (const [element, className] of readable) byClass.set(className, utilities.get(element) ?? '')
  for (const { shader } of shaderElements(component.tree))
    if (shader) byClass.set(shader.className, SHADER_UTILITIES)
  return (className) => byClass.get(className) ?? className
}
