import preview from '#storybook/preview'
import { checkedKitSet, turnsOn, useArgModel, type CheckedArgs } from '#storybook/stories'

import AppCheckbox from './AppCheckbox.vue'

const meta = preview.type<{ args: CheckedArgs }>().meta({
  title: 'Design System/Inputs/Checkbox',
  parameters: {
    docs: { description: { component: 'An option turned on or off, in every state.' } }
  },
  args: { checked: false, disabled: false },
  render: (args) => ({
    components: { AppCheckbox },
    setup: () => ({ args, checked: useArgModel(() => args.checked) }),
    template:
      '<AppCheckbox v-model="checked" :disabled="args.disabled" aria-label="Show layout grids" />'
  })
})

export const Default = meta.story({ play: turnsOn('checkbox', 'Show layout grids') })
export const Checked = meta.story({ args: { checked: true } })
export const Disabled = meta.story({ args: { checked: true, disabled: true } })

/** A checkbox off and on, as OpenPencil's own UI kit draws it, behaving as a Reka checkbox. */
export const Variants = meta.story({ parameters: checkedKitSet('Checkbox') })
