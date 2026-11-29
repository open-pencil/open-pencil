/**
 * How each shadcn/ui component is drawn as a set of its variants, by the module it is in: in every
 * interaction state, with controls built on a Radix root marked with the behaviour they bind.
 */
import { CONTENT_SETS } from './content'
import { CONTROL_SETS } from './controls'
import type { DrawSet } from './drawing'
import { OVERLAY_SETS } from './overlays'

export type { SetDrawing, UI } from './drawing'

/** How each component's set is drawn, by the module it is in. */
export const SETS: Record<string, DrawSet> = { ...CONTROL_SETS, ...CONTENT_SETS, ...OVERLAY_SETS }
