/** @jsxImportSource react */
import { BADGE_STYLES } from '../variants'
import { type Args, choice, ui } from './support'

const Badge = ui('badge', 'Badge')

export default {
  title: 'shadcn/Badge',
  argTypes: { variant: choice(BADGE_STYLES) },
  args: { variant: 'default' }
}

/** A badge in each variant. */
export const Variants = {
  parameters: { openpencil: { variants: { variant: 'Variant' } } },
  render: (args: Args) => <Badge variant={args.variant}>Badge</Badge>
}
