/** @jsxImportSource react */
import { Overlay, overlaySet } from './overlay'
import { type Args, ui } from './support'

const Button = ui('button', 'Button')
const HoverCard = ui('hover-card', 'HoverCard')
const HoverCardTrigger = ui('hover-card', 'HoverCardTrigger')
const HoverCardContent = ui('hover-card', 'HoverCardContent')

export default { title: 'shadcn/Hover Card', args: { open: false } }

/** A hover card closed and open, its content below the trigger. */
export const Variants = {
  parameters: overlaySet('HoverCard', { width: 340, height: 190 }),
  render: (args: Args) => (
    <Overlay
      Root={HoverCard}
      Trigger={HoverCardTrigger}
      trigger={<Button variant="link">@nextjs</Button>}
      content={(place) => (
        <HoverCardContent className={`flex flex-col gap-1 ${place}`}>
          <h4 className="font-semibold">@nextjs</h4>
          <p>The React Framework – created and maintained by @vercel.</p>
          <span className="text-xs text-muted-foreground">Joined December 2021</span>
        </HoverCardContent>
      )}
      open={args.open === true}
    />
  )
}
