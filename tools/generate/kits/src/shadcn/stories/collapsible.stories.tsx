/** @jsxImportSource react */
import { type Args, binary, ui } from './support'

const Collapsible = ui('collapsible', 'Collapsible')
const CollapsibleTrigger = ui('collapsible', 'CollapsibleTrigger')
const CollapsibleContent = ui('collapsible', 'CollapsibleContent')

const ROW = 'rounded-md border px-4 py-2 font-mono text-sm'

export default { title: 'shadcn/Collapsible', args: { open: false } }

/** A collapsible closed and open, which behaves as Radix's. */
export const Variants = {
  parameters: {
    openpencil: {
      variants: { open: 'Open' },
      behaviour: binary('Open', 'open', false),
      reka: 'Collapsible'
    }
  },
  render: (args: Args) => (
    <Collapsible defaultOpen={args.open === true} className="flex w-80 flex-col gap-2">
      <CollapsibleTrigger className="flex items-center justify-between rounded-md px-4 py-2 text-sm font-semibold">
        @peduarte starred 3 repositories
      </CollapsibleTrigger>
      <div className={ROW}>@radix-ui/primitives</div>
      <CollapsibleContent className="flex flex-col gap-2">
        <div className={ROW}>@radix-ui/colors</div>
        <div className={ROW}>@stitches/react</div>
      </CollapsibleContent>
    </Collapsible>
  )
}
