import * as v from 'valibot'

import { TOOLBAR_ALIGNS, TOOLBAR_SIDES } from '@open-pencil/vue/primitives/Toolbar'

import { DEFAULT_TOOLBAR_DOCK } from './dock'
import { DEFAULT_TOOLBAR_LAYOUT, normalizeToolbarLayout } from './layout'

/** A stored toolbar, completed with the entries it does not know. */
export const toolbarLayoutSchema = v.fallback(
  v.pipe(
    v.object({
      groups: v.fallback(v.array(v.array(v.unknown())), () =>
        structuredClone(DEFAULT_TOOLBAR_LAYOUT.groups)
      ),
      hidden: v.fallback(v.array(v.unknown()), () => [])
    }),
    v.transform(({ groups, hidden }) => normalizeToolbarLayout(groups, hidden))
  ),
  () => structuredClone(DEFAULT_TOOLBAR_LAYOUT)
)

/** Where the toolbar was left, read field by field so one bad value keeps the rest. */
export const toolbarDockSchema = v.fallback(
  v.object({
    side: v.fallback(v.picklist(TOOLBAR_SIDES), DEFAULT_TOOLBAR_DOCK.side),
    align: v.fallback(v.picklist(TOOLBAR_ALIGNS), DEFAULT_TOOLBAR_DOCK.align)
  }),
  () => ({ ...DEFAULT_TOOLBAR_DOCK })
)
