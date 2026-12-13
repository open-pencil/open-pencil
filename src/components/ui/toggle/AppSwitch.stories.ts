import preview from '#storybook/preview'
import { checkedKitSet, turnsOn, useArgModel, type CheckedArgs } from '#storybook/stories'

import AppSwitch from './AppSwitch.vue'

const meta = preview.type<{ args: CheckedArgs }>().meta({
  title: 'Design System/Inputs/Switch',
  parameters: {
    docs: { description: { component: 'A setting turned on or off, in every state.' } }
  },
  args: { checked: false, disabled: false },
  render: (args) => ({
    components: { AppSwitch },
    setup: () => ({ args, checked: useArgModel(() => args.checked) }),
    template: '<AppSwitch v-model="checked" :disabled="args.disabled" label="Snap to pixel grid" />'
  })
})

export const Default = meta.story({ play: turnsOn('switch', 'Snap to pixel grid') })
export const DisabledOff = meta.story({ args: { disabled: true } })
export const DisabledOn = meta.story({ args: { checked: true, disabled: true } })

/** A switch off and on, as OpenPencil's own UI kit draws it, behaving as a Reka switch. */
export const Variants = meta.story({ parameters: checkedKitSet('Switch') })
