import { expect, within } from 'storybook/test'

import { BUILT_IN_THEMES, themeStyle, type ThemeDefinition } from '@/app/shell/theme/define'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppInput from '@/components/ui/input/AppInput.vue'

import preview from '#storybook/preview'

import ThemePreview from './ThemePreview.vue'

/** Themes derived from a few picked colors, beside the built-in ones they derive from. */
const THEMES: ThemeDefinition[] = [
  BUILT_IN_THEMES.dark,
  BUILT_IN_THEMES.light,
  {
    id: 'navy',
    name: 'Navy',
    appearance: 'dark',
    colors: { background: '#1b2333', accent: '#8b5cf6' }
  },
  {
    id: 'cocoa',
    name: 'Cocoa',
    appearance: 'dark',
    colors: { background: '#3b2f2a', text: '#6b5f58' },
    radius: 0
  },
  {
    id: 'paper',
    name: 'Paper',
    appearance: 'light',
    colors: { background: '#fdf6e3', text: '#586e75', accent: '#b58900' }
  },
  {
    id: 'sky',
    name: 'Sky',
    appearance: 'light',
    colors: { background: '#e8f0ff', accent: '#0ea5e9' },
    radius: 2
  }
]

const meta = preview.meta({
  title: 'App/Settings/Theme Preview',
  component: ThemePreview,
  parameters: {
    docs: {
      description: {
        component:
          'A theme drawn small in its own colors. Beside each, real components in the same theme show its text and controls.'
      }
    }
  }
})

export const Themes = meta.story({
  render: () => ({
    components: { ThemePreview, AppButton, AppInput },
    setup: () => ({
      themes: THEMES.map((theme) => ({ theme, style: themeStyle(theme), value: theme.name }))
    }),
    template: `
      <div class="grid grid-cols-2 gap-4 bg-canvas p-6">
        <div v-for="{ theme, style, value } in themes" :key="theme.id" class="flex items-center gap-3">
          <ThemePreview :definition="theme" />
          <div :style="style" class="flex flex-col gap-2 rounded-lg border border-border bg-panel p-3 text-xs text-surface">
            <p class="font-medium">{{ theme.name }}</p>
            <p class="text-muted">Muted text on the panel</p>
            <AppInput v-model="value" :aria-label="theme.name + ' name'" />
            <div class="flex gap-2">
              <AppButton color="primary" variant="solid">Save</AppButton>
              <AppButton variant="outline">Cancel</AppButton>
            </div>
            <a href="#" class="text-primary hover:underline">A link</a>
          </div>
        </div>
      </div>
    `
  }),
  play: async ({ canvasElement }) => {
    const previews = canvasElement.querySelectorAll<HTMLElement>('[data-slot="theme-preview"]')
    await expect(previews).toHaveLength(THEMES.length)
    // Each preview draws its own canvas, not the page's.
    await expect(getComputedStyle(previews[0]).backgroundColor).not.toBe(
      getComputedStyle(previews[1]).backgroundColor
    )
    await expect(within(canvasElement).getAllByRole('button', { name: 'Save' })).toHaveLength(
      THEMES.length
    )
  }
})
