/** @jsxImportSource react */
/**
 * shadcn/ui's overlays as sets of their open content: what a tooltip, popover, hover card, menu,
 * or select list shows, and a dialog or sheet without the backdrop that dims the page around it.
 */
import { STATES } from '../variants'
import type { DrawSet } from './drawing'

/**
 * The sides a sheet slides in from, and the room each is drawn in: a side sheet fills the
 * screen's height, which a drawn one does not have.
 */
const SHEET_SIDES = [
  ['right', 'w-80 data-[side=right]:h-72'],
  ['left', 'w-80 data-[side=left]:h-72'],
  ['top', 'w-[480px]'],
  ['bottom', 'w-[480px]']
] as const

const FRUITS = ['Apple', 'Banana', 'Blueberry', 'Grapes']

export const OVERLAY_SETS: Record<string, DrawSet> = {
  tooltip: (ui, { variant }) => {
    const Tooltip = ui('Tooltip')
    const TooltipContent = ui('TooltipContent')
    return {
      variants: [
        <Tooltip key="tooltip" open>
          <TooltipContent {...variant({ Type: 'Default' })}>Add to library</TooltipContent>
        </Tooltip>
      ]
    }
  },
  popover: (ui, { variant }) => {
    const Popover = ui('Popover')
    const PopoverContent = ui('PopoverContent')
    const PopoverHeader = ui('PopoverHeader')
    const PopoverTitle = ui('PopoverTitle')
    const PopoverDescription = ui('PopoverDescription')
    return {
      variants: [
        <Popover key="popover" open>
          <PopoverContent {...variant({ Type: 'Default' })}>
            <PopoverHeader>
              <PopoverTitle>Dimensions</PopoverTitle>
              <PopoverDescription>Set the dimensions for the layer.</PopoverDescription>
            </PopoverHeader>
          </PopoverContent>
        </Popover>
      ]
    }
  },
  'hover-card': (ui, { variant }) => {
    const HoverCard = ui('HoverCard')
    const HoverCardContent = ui('HoverCardContent')
    return {
      variants: [
        <HoverCard key="card" open>
          <HoverCardContent className="flex flex-col gap-1" {...variant({ Type: 'Default' })}>
            <h4 className="font-semibold">@nextjs</h4>
            <p>The React Framework – created and maintained by @vercel.</p>
            <span className="text-xs text-muted-foreground">Joined December 2021</span>
          </HoverCardContent>
        </HoverCard>
      ]
    }
  },
  'dropdown-menu': (ui, { variant }) => {
    const DropdownMenu = ui('DropdownMenu')
    const DropdownMenuContent = ui('DropdownMenuContent')
    const DropdownMenuLabel = ui('DropdownMenuLabel')
    const DropdownMenuItem = ui('DropdownMenuItem')
    const DropdownMenuSeparator = ui('DropdownMenuSeparator')
    const DropdownMenuShortcut = ui('DropdownMenuShortcut')
    return {
      variants: [
        <DropdownMenu key="menu" open>
          <DropdownMenuContent className="w-56" {...variant({ Type: 'Default' })}>
            <DropdownMenuLabel>My Account</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {[
              ['Profile', '⇧⌘P'],
              ['Billing', '⌘B'],
              ['Settings', '⌘S']
            ].map(([item, shortcut]) => (
              <DropdownMenuItem key={item}>
                {item}
                <DropdownMenuShortcut>{shortcut}</DropdownMenuShortcut>
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive">Log out</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ]
    }
  },
  select: (ui, { variant }) => {
    const Select = ui('Select')
    const SelectTrigger = ui('SelectTrigger')
    const SelectValue = ui('SelectValue')
    const SelectContent = ui('SelectContent')
    const SelectItem = ui('SelectItem')
    return [
      {
        rows: ['Default'],
        cell: { width: 208, height: 48 },
        variants: STATES.map((state) => (
          <Select key={state}>
            <SelectTrigger className="w-48" {...variant({ State: state }, { state })}>
              <SelectValue placeholder="Select a fruit" />
            </SelectTrigger>
          </Select>
        ))
      },
      {
        name: 'Select Content',
        variants: [
          // A select without a trigger renders a native select for forms beside its list.
          <Select key="content" open value={FRUITS[1]}>
            <SelectTrigger className="hidden">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" className="w-48" {...variant({ Type: 'Default' })}>
              {FRUITS.map((fruit) => (
                <SelectItem key={fruit} value={fruit}>
                  {fruit}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ]
      }
    ]
  },
  dialog: (ui, { variant }) => {
    const Dialog = ui('Dialog')
    const DialogContent = ui('DialogContent')
    const DialogHeader = ui('DialogHeader')
    const DialogTitle = ui('DialogTitle')
    const DialogDescription = ui('DialogDescription')
    const DialogFooter = ui('DialogFooter')
    const Button = ui('Button', 'button')
    return {
      variants: [
        <Dialog key="dialog" open>
          <DialogContent className="sm:max-w-sm" {...variant({ Type: 'Default' })}>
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
        </Dialog>
      ]
    }
  },
  sheet: (ui, { variant }) => {
    const Sheet = ui('Sheet')
    const SheetContent = ui('SheetContent')
    const SheetHeader = ui('SheetHeader')
    const SheetTitle = ui('SheetTitle')
    const SheetDescription = ui('SheetDescription')
    return {
      variants: SHEET_SIDES.map(([side, width]) => (
        <Sheet key={side} open>
          <SheetContent
            side={side}
            className={width}
            {...variant({ Side: side.charAt(0).toUpperCase() + side.slice(1) })}
          >
            <SheetHeader>
              <SheetTitle>Edit profile</SheetTitle>
              <SheetDescription>
                Make changes to your profile here. Click save when you&apos;re done.
              </SheetDescription>
            </SheetHeader>
          </SheetContent>
        </Sheet>
      ))
    }
  }
}
