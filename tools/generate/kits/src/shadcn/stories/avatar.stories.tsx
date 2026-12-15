/** @jsxImportSource react */
import { AVATAR_SIZES } from '../variants'
import { type Args, choice, ui } from './support'

const Avatar = ui('avatar', 'Avatar')
const AvatarFallback = ui('avatar', 'AvatarFallback')

export default {
  title: 'shadcn/Avatar',
  argTypes: { size: choice(AVATAR_SIZES) },
  args: { size: 'default' }
}

/** An avatar in each size. */
export const Variants = {
  parameters: { openpencil: { variants: { size: 'Size' } } },
  render: (args: Args) => (
    <Avatar size={args.size}>
      <AvatarFallback>CN</AvatarFallback>
    </Avatar>
  )
}
