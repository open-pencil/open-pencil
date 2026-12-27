/** @jsxImportSource react */
import { Overlay, overlaySet } from './overlay'
import { type Args, ui } from './support'

const Button = ui('button', 'Button')
const Dialog = ui('dialog', 'Dialog')
const DialogTrigger = ui('dialog', 'DialogTrigger')
const DialogContent = ui('dialog', 'DialogContent')
const DialogHeader = ui('dialog', 'DialogHeader')
const DialogTitle = ui('dialog', 'DialogTitle')
const DialogDescription = ui('dialog', 'DialogDescription')
const DialogFooter = ui('dialog', 'DialogFooter')

export default { title: 'shadcn/Dialog', args: { open: false } }

/** A dialog closed and open, its content below the trigger, without a backdrop. */
export const Variants = {
  parameters: overlaySet('Dialog', { width: 420, height: 260 }),
  render: (args: Args) => (
    <Overlay
      Root={Dialog}
      Trigger={DialogTrigger}
      trigger={<Button variant="outline">Edit profile</Button>}
      content={(place) => (
        <DialogContent className={`w-96 sm:max-w-sm ${place}`}>
          <DialogHeader>
            <DialogTitle>Edit profile</DialogTitle>
            <DialogDescription>
              Make changes to your profile here. Click save when you&apos;re done.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline">Cancel</Button>
            <Button>Save changes</Button>
          </DialogFooter>
        </DialogContent>
      )}
      open={args.open === true}
    />
  )
}
