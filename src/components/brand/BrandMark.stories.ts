import preview from '#storybook/preview'

import BrandMark from './BrandMark.vue'
import type { BrandMarkProps } from './types'

const meta = preview.type<{ args: BrandMarkProps }>().meta({
  title: 'App/Brand/Mark',
  component: BrandMark,
  args: { variant: 'mark', appearance: 'light', class: 'size-32' }
})

export const Mark = meta.story()
export const Micro = meta.story({ args: { variant: 'micro', class: 'size-4' } })
export const Monochrome = meta.story({ args: { variant: 'mono' } })
export const AppIcon = meta.story({ args: { variant: 'app-icon' } })
export const AppIconDark = meta.story({
  args: { variant: 'app-icon', appearance: 'dark' },
  render: (args) => ({
    components: { BrandMark },
    setup: () => ({ args }),
    template: '<div class="bg-panel p-8"><BrandMark v-bind="args" /></div>'
  })
})
export const Dark = meta.story({
  args: { appearance: 'dark' },
  render: (args) => ({
    components: { BrandMark },
    setup: () => ({ args }),
    template: '<div class="bg-canvas p-8"><BrandMark v-bind="args" /></div>'
  })
})
