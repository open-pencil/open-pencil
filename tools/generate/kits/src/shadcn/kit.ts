import { join } from 'node:path'

import type { KitDefinition } from '../kit'
import { shadcnSources } from './sources'

/** shadcn/ui, as its CLI sets up a project on Radix with the nova style, in light and dark. */
export const SHADCN_KIT: KitDefinition = {
  name: 'shadcn/ui',
  // shadcn/ui's own license, which the components the file draws come under.
  license: 'MIT',
  credits: [
    { name: 'shadcn/ui', author: 'shadcn', url: 'https://ui.shadcn.com', license: 'MIT' },
    {
      name: 'Radix Primitives',
      author: 'WorkOS',
      url: 'https://www.radix-ui.com/primitives',
      license: 'MIT'
    },
    { name: 'Lucide', author: 'Lucide Contributors', url: 'https://lucide.dev', license: 'ISC' },
    { name: 'Geist', author: 'Vercel', url: 'https://vercel.com/font', license: 'OFL-1.1' }
  ],
  page: join(import.meta.dir, 'page.tsx'),
  modes: [{ name: 'Light' }, { name: 'Dark', rootAttributes: { class: 'dark' } }],
  sources: shadcnSources,
  // shadcn's examples sit in its docs site's wrapper, which fills a screen; here they take the
  // room they need.
  css: '[data-slot="example-wrapper"] { min-height: 0; }',
  instances: join(import.meta.dir, 'variants.ts')
}
