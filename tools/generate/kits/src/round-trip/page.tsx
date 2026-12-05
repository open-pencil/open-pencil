/** @jsxImportSource react */
/**
 * The page a round trip draws: each variant of each component the export generated, rendered
 * from the generated component with the args its story gives it, in the interaction state the
 * variant shows, in a box named after the variant it draws so the import finds it.
 */
import type { ReactElement } from 'react'
import * as v from 'valibot'

import { kitComponent, type KitModules } from '../kit'

/** The module the page reads what to draw from, beside the generated components. */
export const PLAN_MODULE = 'round-trip-plan'

/** The id that names a drawn variant's element, and so its layer, after the variant. */
export const VARIANT_PREFIX = 'variant:'

const planSchema = v.array(
  v.object({
    module: v.string(),
    name: v.string(),
    variants: v.array(
      v.object({
        variantId: v.string(),
        args: v.record(v.string(), v.union([v.string(), v.boolean()])),
        state: v.nullable(v.string())
      })
    )
  })
)

/** What a round trip draws: each generated component, by its module and export, and its variants. */
export type RoundTripPlan = v.InferOutput<typeof planSchema>

/** The engine's name for each interaction state, as `data-force-state` takes it. */
const FORCED: Record<string, string> = { hover: 'hover', pressed: 'active', focus: 'focus-visible' }

export default function page(_marks: unknown, modules: KitModules): ReactElement {
  const plan = v.parse(planSchema, modules[PLAN_MODULE]?.default)
  return (
    <div className="flex flex-col gap-8 bg-background p-8 text-foreground font-sans">
      {plan.map(({ module, name, variants }) => {
        const Component = kitComponent(modules, module, name)
        return (
          <div key={module} className="flex flex-wrap items-start gap-4">
            {variants.map(({ variantId, args, state }) => (
              // Named around the component, as a field's id goes to its input, not its root.
              <div key={variantId} id={`${VARIANT_PREFIX}${variantId}`} className="flex">
                <Component {...args} data-force-state={state ? FORCED[state] : undefined} />
              </div>
            ))}
          </div>
        )
      })}
    </div>
  )
}
