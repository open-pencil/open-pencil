/** @jsxImportSource react */
import { STATES } from '../variants'
import { type Args, ui } from './support'

const Slider = ui('slider', 'Slider')

export default { title: 'shadcn/Slider', args: { disabled: false } }

/** A slider at half its range, in every state, which behaves as Radix's. */
export const Variants = {
  parameters: {
    openpencil: {
      states: STATES,
      behaviour: { numbers: { value: { default: 50 } }, states: 'State' },
      reka: 'Slider',
      cell: { width: 248, height: 40 }
    }
  },
  render: (args: Args) => <Slider defaultValue={[50]} className="w-60" disabled={args.disabled} />
}
