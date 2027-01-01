import { expect, waitFor, within } from 'storybook/test'

import { BUILT_IN_THEMES, type ThemeDefinition } from '@/app/shell/theme/define'

import preview from '#storybook/preview'

import ThemeWindow from './ThemeWindow.vue'

/** A theme that restyles components with classes the app was not built with. */
const PILLS: ThemeDefinition = {
  id: 'custom-pills',
  name: 'Pills',
  appearance: 'light',
  colors: { background: '#f4f6f0', text: '#1e2a22', accent: '#3f7d5a' },
  radius: 1.5,
  components: {
    // As in Nuxt UI, variants apply over slots: the shape is chosen, not overridden.
    button: { slots: { base: 'tracking-[0.0625rem]' }, defaultVariants: { shape: 'pill' } },
    iconButton: { variants: { size: { sm: 'rounded-full' } } },
    menu: { slots: { content: 'rounded-2xl', item: 'rounded-lg py-2' } },
    input: { slots: { base: 'rounded-full' } }
  }
}

const meta = preview.type<{ args: { definition: ThemeDefinition } }>().meta({
  title: 'App/Settings/Theme Window',
  component: ThemeWindow,
  args: { definition: BUILT_IN_THEMES.dark },
  render: (args) => ({
    components: { ThemeWindow },
    setup: () => ({ args }),
    template: '<div class="max-w-2xl bg-panel p-4"><ThemeWindow v-bind="args" /></div>'
  })
})

export const Dark = meta.story()
export const Light = meta.story({ args: { definition: BUILT_IN_THEMES.light } })

/** Classes only the theme names are built when it is shown, and reach its components alone. */
export const ComponentOverrides = meta.story({
  args: { definition: PILLS },
  play: async ({ canvasElement }) => {
    const window = canvasElement.querySelector<HTMLElement>('[data-slot="theme-window"]')
    if (!window) throw new Error('No theme window')
    const share = within(window).getByText('Share')
    await waitFor(() =>
      expect(Number.parseFloat(getComputedStyle(share).borderRadius)).toBeGreaterThan(
        share.offsetHeight / 2
      )
    )
    // A class no theme file of the app names, so only the theme's own CSS can give it.
    await expect(getComputedStyle(share).letterSpacing).toBe('1px')
  }
})
