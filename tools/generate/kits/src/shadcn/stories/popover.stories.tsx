/** @jsxImportSource react */
import { Overlay, overlaySet } from './overlay'
import { type Args, ui } from './support'

const Button = ui('button', 'Button')
const Popover = ui('popover', 'Popover')
const PopoverTrigger = ui('popover', 'PopoverTrigger')
const PopoverContent = ui('popover', 'PopoverContent')
const PopoverHeader = ui('popover', 'PopoverHeader')
const PopoverTitle = ui('popover', 'PopoverTitle')
const PopoverDescription = ui('popover', 'PopoverDescription')

export default { title: 'shadcn/Popover', args: { open: false } }

/** A popover closed and open, its content below the trigger. */
export const Variants = {
  parameters: overlaySet('Popover', { width: 320, height: 160 }),
  render: (args: Args) => (
    <Overlay
      Root={Popover}
      Trigger={PopoverTrigger}
      trigger={<Button variant="outline">Open popover</Button>}
      content={(place) => (
        <PopoverContent className={place}>
          <PopoverHeader>
            <PopoverTitle>Dimensions</PopoverTitle>
            <PopoverDescription>Set the dimensions for the layer.</PopoverDescription>
          </PopoverHeader>
        </PopoverContent>
      )}
      open={args.open === true}
    />
  )
}
