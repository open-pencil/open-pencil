import { expect, userEvent, within } from 'storybook/test'
import { ref } from 'vue'

import AppButton from '@/components/ui/button/AppButton.vue'

import preview from '#storybook/preview'
import { useArgModel } from '#storybook/stories'

import AppCollapsible from './AppCollapsible.vue'

const meta = preview.type<{ args: { label: string } }>().meta({
  title: 'Design System/Layout/Collapsible',
  parameters: {
    docs: { description: { component: 'A section that opens to show what it holds.' } }
  },
  args: { label: 'Advanced settings' },
  render: (args) => ({
    components: { AppCollapsible, AppButton },
    setup: () => ({ args, open: ref(false) }),
    template: `
      <div class="max-w-md bg-panel p-4 text-surface">
        <AppCollapsible v-model:open="open" :label="args.label">
          <p class="pb-3 text-xs text-muted">Content inside the animated height wrapper.</p>
        </AppCollapsible>
      </div>`
  })
})

export const Collapsed = meta.story()
export const OpenByDefault = meta.story({
  render: (args) => ({
    components: { AppCollapsible },
    setup: () => ({ args, open: ref(true) }),
    template: `
      <div class="max-w-md bg-panel p-4 text-surface">
        <AppCollapsible v-model:open="open" :label="args.label">
          <p class="pb-3 text-xs text-muted">Visible on first render.</p>
        </AppCollapsible>
      </div>`
  })
})
export const WithActions = meta.story({
  render: (args) => ({
    components: { AppCollapsible, AppButton },
    setup: () => ({ args, open: ref(false) }),
    template: `
      <div class="max-w-md bg-panel p-4 text-surface">
        <AppCollapsible v-model:open="open" :label="args.label">
          <template #actions><AppButton size="xs" variant="outline">Action</AppButton></template>
          <p class="pb-3 text-xs text-muted">Row action stays next to the trigger.</p>
        </AppCollapsible>
      </div>`
  })
})
export const Toggles = meta.story({
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const trigger = canvas.getByRole('button', { name: 'Advanced settings' })
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(trigger)
    await expect(trigger).toHaveAttribute('aria-expanded', 'true')
    await expect(canvas.getByText('Content inside the animated height wrapper.')).toBeVisible()
  }
})

/**
 * A section closed and open, as OpenPencil's own UI kit draws it, which behaves as a Reka
 * collapsible (`parameters.openpencil`).
 */
export const Variants = meta.type<{ args: { open: boolean } }>().story({
  args: { label: 'Layout', open: false },
  parameters: {
    openpencil: {
      variants: { open: 'Open' },
      behaviour: { values: { open: { property: 'Open', on: 'On', off: 'Off' } } },
      reka: 'Collapsible',
      cell: { width: 280, height: 120 }
    }
  },
  render: (args) => ({
    components: { AppCollapsible },
    setup: () => ({ args, open: useArgModel(() => args.open) }),
    template: `
      <AppCollapsible v-model:open="open" :label="args.label" class="w-64">
        <template #label>{{ args.label }}</template>
        <p class="p-2 text-xs text-muted">Auto layout, gap 8</p>
      </AppCollapsible>`
  })
})
