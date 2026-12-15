/** @jsxImportSource react */
import { STATES } from '../variants'
import { type Args, binary, ui } from './support'

const Checkbox = ui('checkbox', 'Checkbox')

export default { title: 'shadcn/Checkbox', args: { checked: false, disabled: false } }

/** A checkbox off and on, in every state, which behaves as Radix's. */
export const Variants = {
  parameters: {
    openpencil: {
      variants: { checked: 'Checked' },
      states: STATES,
      behaviour: binary('Checked'),
      reka: 'Checkbox',
      cell: { width: 96, height: 40 }
    }
  },
  render: (args: Args) => (
    <Checkbox defaultChecked={args.checked === true} disabled={args.disabled} />
  )
}
