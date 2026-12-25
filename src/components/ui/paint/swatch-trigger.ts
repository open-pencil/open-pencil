import type { Fill } from '@open-pencil/scene-graph'
import type { Color } from '@open-pencil/scene-graph/primitives'

import { defineComponentUI } from '@/components/ui/theming'
import fillSwatchTriggerTheme from '@/theme/paint/swatch-trigger'

export const useFillSwatchTriggerUI = defineComponentUI('fillSwatchTrigger', fillSwatchTriggerTheme)

/** The fill a swatch draws for a plain colour, such as a page background or an effect's. */
export function solidFill(color: Color, opacity = 1): Fill {
  return { type: 'SOLID', color, opacity, visible: true }
}
