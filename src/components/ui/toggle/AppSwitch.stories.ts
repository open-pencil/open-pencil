import { expect, userEvent, within } from 'storybook/test'
import { ref } from 'vue'

import preview from '#storybook/preview'

import AppSwitch from './AppSwitch.vue'

interface Args {
  checked: boolean
  disabled: boolean
}

const meta = preview.type<{ args: Args }>().meta({
  title: 'Design System/Inputs/Switch',
  parameters: {
    docs: { description: { component: 'A setting turned on or off, in every state.' } }
  },
  args: { checked: false, disabled: false },
  render: (args) => ({
    components: { AppSwitch },
    setup: () => ({ args, checked: ref(args.checked) }),
    template: '<AppSwitch v-model="checked" :disabled="args.disabled" label="Snap to pixel grid" />'
  })
})

export const Default = meta.story({
  play: async ({ canvasElement }) => {
    const control = within(canvasElement).getByRole('switch', { name: 'Snap to pixel grid' })
    await userEvent.click(control)
    await expect(control).toBeChecked()
  }
})
export const Checked = meta.story({ args: { checked: true } })
export const Disabled = meta.story({ args: { checked: true, disabled: true } })

/**
 * A switch off and on, as OpenPencil's own UI kit draws it: a set with every interaction state
 * that behaves as a Reka switch (`parameters.openpencil`).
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
      reka: 'Switch',
      cell: { width: 96, height: 40 }
    }
  }
})
