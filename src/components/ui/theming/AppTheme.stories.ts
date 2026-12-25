import { expect, userEvent, within } from 'storybook/test'
import { ref } from 'vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import { AppDialog } from '@/components/ui/dialog'
import AppInput from '@/components/ui/input/AppInput.vue'

import preview from '#storybook/preview'

import AppTheme from './AppTheme.vue'
import type { ThemeOverrides } from './components'

const meta = preview.meta({
  title: 'Design System/Layout/Theme',
  component: AppTheme,
  parameters: {
    docs: {
      description: {
        component:
          'Restyles the shared components inside it: their slots, variants, and default variants.'
      }
    }
  }
})

const pill: ThemeOverrides = {
  button: { defaultVariants: { shape: 'pill', size: 'lg' } },
  input: { variants: { tone: { default: 'rounded-full' } }, defaultVariants: { size: 'lg' } },
  dialog: { slots: { content: 'rounded-none' } }
}

/** The theme changes while its components are on the page; one that chose a shape keeps it. */
export const Switching = meta.story({
  render: () => ({
    components: { AppTheme, AppButton, AppInput },
    setup() {
      const ui = ref<ThemeOverrides>({})
      return { ui, pill, name: ref('Untitled') }
    },
    template: `
      <div class="flex flex-col items-start gap-4 bg-panel p-6">
        <AppButton variant="outline" @click="ui = pill">Round the controls</AppButton>
        <AppTheme :ui="ui">
          <div class="flex items-center gap-3">
            <AppButton color="primary" variant="solid">Themed</AppButton>
            <AppButton variant="outline" shape="square">Square</AppButton>
            <AppInput v-model="name" aria-label="Name" />
          </div>
        </AppTheme>
      </div>
    `
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const radius = (element: HTMLElement) =>
      Number.parseFloat(getComputedStyle(element).borderRadius)
    const themed = canvas.getByRole('button', { name: 'Themed' })
    const square = canvas.getByRole('button', { name: 'Square' })
    const field = canvas.getByRole('textbox', { name: 'Name' })
    const before = { square: radius(square), height: themed.offsetHeight }

    await userEvent.click(canvas.getByRole('button', { name: 'Round the controls' }))

    await expect(radius(themed)).toBeGreaterThan(themed.offsetHeight / 2)
    await expect(radius(field)).toBeGreaterThan(field.offsetHeight / 2)
    await expect(themed.offsetHeight).toBeGreaterThan(before.height)
    await expect(radius(square)).toBe(before.square)
  }
})

/** A dialog is drawn at the end of the page and still follows the theme it was opened from. */
export const Dialog = meta.story({
  render: () => ({
    components: { AppTheme, AppButton, AppDialog },
    setup: () => ({ pill, open: ref(true) }),
    template: `
      <AppTheme :ui="pill">
        <AppDialog v-model:open="open" heading="Rename file" description="Everyone sees the new name.">
          <template #footer><AppButton color="primary" variant="solid">Rename</AppButton></template>
        </AppDialog>
      </AppTheme>
    `
  }),
  play: async () => {
    const dialog = await within(document.body).findByRole('dialog', { name: 'Rename file' })
    await expect(getComputedStyle(dialog).borderRadius).toBe('0px')
  }
})
