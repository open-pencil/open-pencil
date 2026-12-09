import IconLucideGrid2x2 from '~icons/lucide/grid-2x2'
import IconLucidePenTool from '~icons/lucide/pen-tool'
import IconLucidePresentation from '~icons/lucide/presentation'
import IconLucideStickyNote from '~icons/lucide/sticky-note'

import type { DocumentKind } from '@open-pencil/scene-graph'

/**
 * The icon each kind of document shows: on Home's create buttons, before its files' names, and on
 * its tab.
 */
export const DOCUMENT_KIND_ICONS = {
  design: IconLucidePenTool,
  board: IconLucideStickyNote,
  slides: IconLucidePresentation,
  pixel: IconLucideGrid2x2
} as const satisfies Record<DocumentKind, unknown>
