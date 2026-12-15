import { buttonTheme } from '@open-pencil/theme'

import preview from '#storybook/preview'

import AppButton from './AppButton.vue'

/** A select control over the values the button's theme declares for `variant`. */
const themeOptions = (variant: keyof typeof buttonTheme.variants) => ({
  control: 'select' as const,
  options: Object.keys(buttonTheme.variants[variant])
})

type AppButtonStoryArgs = {
  color: 'neutral' | 'primary' | 'error'
  variant: 'solid' | 'outline' | 'soft' | 'subtle' | 'ghost' | 'link'
  size: 'xs' | 'sm' | 'md' | 'lg'
  shape: 'square' | 'rounded' | 'pill'
  disabled: boolean
  loading: boolean
}

const meta = preview.type<{ args: AppButtonStoryArgs }>().meta({
  title: 'Design System/Actions/Button',
  component: AppButton,
  parameters: {
    docs: {
      description: {
        component: 'An action in a panel, dialog, or toolbar, in a colour, a variant, and a size.'
      }
    }
  },
  argTypes: {
    color: themeOptions('color'),
    variant: themeOptions('variant'),
    size: themeOptions('size'),
    shape: themeOptions('shape')
  },
  args: {
    color: 'neutral',
    variant: 'ghost',
    size: 'sm',
    shape: 'rounded',
    disabled: false,
    loading: false
  },
  render: (args) => ({
    components: { AppButton },
    setup: () => ({ args }),
    template: `
      <div class="flex min-h-40 flex-wrap items-center gap-3 bg-canvas p-6 text-surface">
        <AppButton v-bind="args">
          <template #leading><icon-lucide-copy /></template>
          Copy diagnostics
        </AppButton>
        <AppButton v-bind="args" variant="solid" color="primary">Primary action</AppButton>
        <AppButton v-bind="args" color="error">
          <template #leading><icon-lucide-trash-2 /></template>
          Clear
        </AppButton>
      </div>
    `
  })
})

export const Default = meta.story()
export const Solid = meta.story({ args: { color: 'primary', variant: 'solid' } })
export const Outline = meta.story({ args: { color: 'neutral', variant: 'outline' } })
export const Error = meta.story({ args: { color: 'error', variant: 'ghost' } })
export const Link = meta.story({ args: { color: 'primary', variant: 'link' } })
export const Disabled = meta.story({ args: { disabled: true } })
export const Loading = meta.story({ args: { loading: true } })
export const ColorMatrix = meta.story({
  render: () => ({
    components: { AppButton },
    setup: () => ({
      colors: ['neutral', 'primary', 'error'],
      variants: ['solid', 'outline', 'soft', 'subtle', 'ghost', 'link']
    }),
    template: `
      <div class="space-y-4 bg-panel p-6 text-surface">
        <div v-for="color in colors" :key="color" class="flex flex-wrap items-center gap-3">
          <AppButton v-for="variant in variants" :key="variant" :color="color" :variant="variant">{{ color }} {{ variant }}</AppButton>
          <AppButton :color="color" variant="solid" disabled>Disabled</AppButton>
        </div>
      </div>
    `
  })
})

export const ConstrainedLabels = meta.story({
  render: () => ({
    components: { AppButton },
    template: `
      <div class="flex w-64 flex-col gap-3 bg-panel p-4 text-surface">
        <AppButton variant="outline" :ui="{ base: 'w-16' }">保存设置</AppButton>
        <AppButton variant="outline" :ui="{ base: 'h-auto w-32 whitespace-normal py-2' }">A deliberately wrapping action label</AppButton>
      </div>
    `
  })
})

export const Sizes = meta.story({
  render: () => ({
    components: { AppButton },
    template: `
      <div class="flex items-center gap-3 bg-canvas p-6 text-surface">
        <AppButton size="xs">Extra small</AppButton>
        <AppButton size="sm">Small</AppButton>
        <AppButton size="md">Medium</AppButton>
        <AppButton size="lg">Large</AppButton>
      </div>
    `
  })
})

/**
 * One button in each colour, variant, and size, as OpenPencil's own UI kit draws it: a set with
 * every interaction state, which behaves as a Reka button (`parameters.openpencil`).
 */
export const Variants = meta.story({
  parameters: {
    openpencil: {
      variants: { color: 'Color', variant: 'Variant', size: 'Size' },
      states: true,
      behaviour: { states: 'State' },
      element: 'Button.Root',
      cell: { width: 136, height: 52 }
    }
  },
  render: (args) => ({
    components: { AppButton },
    setup: () => ({ args }),
    template: '<AppButton v-bind="args">Button</AppButton>'
  })
})
