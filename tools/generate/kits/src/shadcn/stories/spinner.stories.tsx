/** @jsxImportSource react */
import { SPINNER_SIZES } from '../variants'
import { type Args, ui } from './support'

const Spinner = ui('spinner', 'Spinner')

export default {
  title: 'shadcn/Spinner',
  // Each size stands for the classes shadcn's examples size the spinner with.
  argTypes: {
    size: {
      control: 'select',
      options: SPINNER_SIZES.map(([size]) => size),
      mapping: Object.fromEntries(SPINNER_SIZES.map(([size, classes]) => [size, classes]))
    }
  },
  args: { size: 'Small' }
}

/** A spinner in each size. */
export const Variants = {
  parameters: { openpencil: { variants: { size: 'Size' } } },
  render: (args: Args) => <Spinner className={String(args.size)} />
}
