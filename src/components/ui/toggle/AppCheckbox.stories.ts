import { expect, userEvent, within } from 'storybook/test'
import { ref } from 'vue'

import preview from '#storybook/preview'

import AppCheckbox from './AppCheckbox.vue'

interface Args {
  checked: boolean
  disabled: boolean
}

const meta = preview.type<{ args: Args }>().meta({
  title: 'Design System/Inputs/Checkbox',
  parameters: {
    docs: { description: { component: 'An option turned on or off, in every state.' } }
  },
  args: { checked: false, disabled: false },
  render: (args) => ({
    components: { AppCheckbox },
    setup: () => ({ args, checked: ref(args.checked) }),
    template:
      '<AppCheckbox v-model="checked" :disabled="args.disabled" aria-label="Show layout grids" />'
  })
})

export const Default = meta.story({
  play: async ({ canvasElement }) => {
    const checkbox = within(canvasElement).getByRole('checkbox', { name: 'Show layout grids' })
    await userEvent.click(checkbox)
    await expect(checkbox).toBeChecked()
  }
})
export const Checked = meta.story({ args: { checked: true } })
export const Disabled = meta.story({ args: { checked: true, disabled: true } })

/**
 * A checkbox off and on, as OpenPencil's own UI kit draws it: a set with every interaction state
 * that behaves as a Reka checkbox (`parameters.openpencil`).
 */
export const Variants = meta.story({
  parameters: {
    openpencil: {
      variants: { checked: 'Checked' },
      states: true,
      behaviour: {
        values: { value: { property: 'Checked', on: 'On', off: 'Off' } },
        states: 'State'
      },
      reka: 'Checkbox',
      cell: { width: 96, height: 40 }
    }
  }
})
