/** @jsxImportSource react */
import { ITEM_STYLES } from '../variants'
import { type Args, choice, ui } from './support'

const Item = ui('item', 'Item')
const ItemContent = ui('item', 'ItemContent')
const ItemTitle = ui('item', 'ItemTitle')
const ItemDescription = ui('item', 'ItemDescription')
const ItemActions = ui('item', 'ItemActions')
const Button = ui('button', 'Button')

export default {
  title: 'shadcn/Item',
  argTypes: { variant: choice(ITEM_STYLES) },
  args: { variant: 'default' }
}

/** An item in each variant. */
export const Variants = {
  parameters: { openpencil: { variants: { variant: 'Variant' } } },
  render: (args: Args) => (
    <Item variant={args.variant} className="w-96">
      <ItemContent>
        <ItemTitle>Basic Item</ItemTitle>
        <ItemDescription>A simple item with title and description.</ItemDescription>
      </ItemContent>
      <ItemActions>
        <Button variant="outline" size="sm">
          Action
        </Button>
      </ItemActions>
    </Item>
  )
}
