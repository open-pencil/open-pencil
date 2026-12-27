/** @jsxImportSource react */
import { BUTTON_SIZES, BUTTON_STYLES, STATES } from '../variants'
import { type Args, choice, ui } from './support'

const Button = ui('button', 'Button')

export default {
  title: 'shadcn/Button',
  argTypes: { variant: choice(BUTTON_STYLES), size: choice(BUTTON_SIZES) },
  args: { variant: 'default', size: 'default', disabled: false }
}

/** A button in each variant and size, which shows hover, focus, and disabled as its State. */
export const Variants = {
  parameters: {
    openpencil: {
      variants: { variant: 'Variant', size: 'Size' },
      states: STATES,
      behaviour: { states: 'State' },
      element: 'Button.Root',
      cell: { width: 136, height: 52 }
    }
  },
  render: (args: Args) => <Button {...args}>Button</Button>
}
