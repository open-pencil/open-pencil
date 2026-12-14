/** @jsxImportSource react */
import { ABOVE, Overlay, overlaySet } from './overlay'
import { type Args, ui } from './support'

const Button = ui('button', 'Button')
const Tooltip = ui('tooltip', 'Tooltip')
const TooltipTrigger = ui('tooltip', 'TooltipTrigger')
const TooltipContent = ui('tooltip', 'TooltipContent')

export default { title: 'shadcn/Tooltip', args: { open: false } }

/** A tooltip closed and open, its content above the trigger. */
export const Variants = {
  parameters: overlaySet('Tooltip', { width: 200, height: 120 }, 'center'),
  render: (args: Args) => (
    <Overlay
      Root={Tooltip}
      Trigger={TooltipTrigger}
      trigger={<Button variant="outline">Hover</Button>}
      content={(place) => <TooltipContent className={place}>Add to library</TooltipContent>}
      place={ABOVE}
      open={args.open === true}
    />
  )
}
