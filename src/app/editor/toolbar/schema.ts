import * as v from 'valibot'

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
