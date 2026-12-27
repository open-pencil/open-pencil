/** @jsxImportSource react */
import { STATES } from '../variants'
import { type Args, binary, ui } from './support'

const Switch = ui('switch', 'Switch')

export default { title: 'shadcn/Switch', args: { checked: false, disabled: false } }

/** A switch off and on, in every state, which behaves as Radix's. */
export const Variants = {
  parameters: {
    openpencil: {
      variants: { checked: 'Checked' },
      states: STATES,
      behaviour: binary('Checked'),
      reka: 'Switch',
      cell: { width: 96, height: 40 }
    }
  },
  render: (args: Args) => <Switch defaultChecked={args.checked === true} disabled={args.disabled} />
}
