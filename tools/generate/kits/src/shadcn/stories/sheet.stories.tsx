/** @jsxImportSource react */
import { Overlay, overlaySet } from './overlay'
import { type Args, ui } from './support'

const Button = ui('button', 'Button')
const Sheet = ui('sheet', 'Sheet')
const SheetTrigger = ui('sheet', 'SheetTrigger')
const SheetContent = ui('sheet', 'SheetContent')
const SheetHeader = ui('sheet', 'SheetHeader')
const SheetTitle = ui('sheet', 'SheetTitle')
const SheetDescription = ui('sheet', 'SheetDescription')

/**
 * The room a sheet is drawn in from each side: a side sheet fills the screen's height, and a top
 * or bottom one its width, which a drawn one, placed beside its trigger, does not have.
 */
const SIDES: Record<string, string> = {
  right: 'data-[side=right]:top-full data-[side=right]:w-80 data-[side=right]:h-72',
  left: 'data-[side=left]:top-full data-[side=left]:w-80 data-[side=left]:h-72',
  top: 'w-[480px] data-[side=top]:top-full',
  bottom: 'w-[480px] data-[side=bottom]:bottom-auto'
}

export default {
  title: 'shadcn/Sheet',
  argTypes: { side: { control: 'select', options: Object.keys(SIDES) } },
  args: { side: 'right', open: false }
}

/** A sheet from each side, closed and open: a dialog that slides in from a side of the screen. */
export const Variants = {
  parameters: (() => {
    const { openpencil } = overlaySet('Dialog', { width: 520, height: 360 })
    return { openpencil: { ...openpencil, variants: { side: 'Side', open: 'Open' } } }
  })(),
  render: (args: Args) => (
    <Overlay
      Root={Sheet}
      Trigger={SheetTrigger}
      trigger={<Button variant="outline">Open</Button>}
      content={(place) => (
        <SheetContent side={args.side} className={`${SIDES[String(args.side)]} ${place}`}>
          <SheetHeader>
            <SheetTitle>Edit profile</SheetTitle>
            <SheetDescription>
              Make changes to your profile here. Click save when you&apos;re done.
            </SheetDescription>
          </SheetHeader>
        </SheetContent>
      )}
      open={args.open === true}
    />
  )
}
