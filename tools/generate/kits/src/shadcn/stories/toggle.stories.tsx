/** @jsxImportSource react */
import { TOGGLE_STYLES, STATES } from '../variants'
import { type Args, binary, choice, ui } from './support'

const Toggle = ui('toggle', 'Toggle')

export default {
  title: 'shadcn/Toggle',
  argTypes: { variant: choice(TOGGLE_STYLES) },
  args: { variant: 'default', pressed: false, disabled: false }
}

/** A toggle in each variant, off and on, in every state, which behaves as Radix's. */
export const Variants = {
  parameters: {
    openpencil: {
      variants: { variant: 'Variant', pressed: 'Pressed' },
      states: STATES,
      behaviour: binary('Pressed'),
      reka: 'Toggle',
      cell: { width: 112, height: 52 }
    }
  },
  render: (args: Args) => (
    <Toggle variant={args.variant} defaultPressed={args.pressed === true} disabled={args.disabled}>
      Bold
    </Toggle>
  )
}
