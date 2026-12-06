import type { KitComponentProps, KitMarks, KitState } from '#kits/kit'
/** @jsxImportSource react */
/**
 * shadcn/ui's overlays as components that open: each set draws its trigger, and in its Open
 * variant the content it opens where it shows, beside the trigger and outside the component, as
 * a page shows it. A dialog or sheet is drawn without the backdrop that dims the page around it.
 */
import type { ComponentType, ReactElement, ReactNode } from 'react'

import { OFF_ON, STATES } from '../variants'
import type { DrawSet, SetDrawing } from './drawing'

/**
 * The sides a sheet slides in from, and the room each is drawn in: a side sheet fills the
 * screen's height, and a top or bottom one its width, which a drawn one, placed beside its
 * trigger, does not have.
 */
const SHEET_SIDES = [
  ['right', 'data-[side=right]:top-full data-[side=right]:w-80 data-[side=right]:h-72'],
  ['left', 'data-[side=left]:top-full data-[side=left]:w-80 data-[side=left]:h-72'],
  ['top', 'w-[480px] data-[side=top]:top-full'],
  ['bottom', 'w-[480px] data-[side=bottom]:bottom-auto']
] as const

const FRUITS = ['Apple', 'Banana', 'Blueberry', 'Grapes']

/** An overlay's open value, bound to its Open variants. */
const OPEN = { property: 'Open', on: 'On', off: 'Off' }

/** Where the content shows: below the trigger, or above it for a tooltip. */
const BELOW = 'absolute left-0 top-full mt-2'
const ABOVE = 'absolute left-0 bottom-full mb-2'

type Part = ComponentType<KitComponentProps>

interface Overlay {
  /** The Reka namespace of its behaviour, such as `Popover`. */
  namespace: string
  Root: Part
  Trigger: Part
  /** What the trigger draws, which the trigger part holds. */
  trigger: ReactNode
  /** Whether the trigger draws itself around `trigger`, as a select's does, rather than a frame. */
  ownTrigger?: boolean
  /**
   * The content, drawn open in the Open variant and kept, hidden, in the Off one, placed where
   * it shows by the classes it is given.
   */
  content: (place: string) => ReactElement
  place?: string
  /** More variant properties, such as a select's state or a sheet's side. */
  properties?: Record<string, string>
  state?: KitState
  values?: Record<string, string | typeof OPEN>
  states?: string
}

/**
 * One variant of an overlay: the component around its trigger, which is the control, and the
 * content placed where it shows. Radix's roots render no element, so the element around them
 * carries the behaviour, and the root only has its parts mark themselves.
 */
function overlay(
  { variant, marksParts }: KitMarks,
  open: (typeof OFF_ON)[number],
  item: Overlay
): ReactElement {
  const { Root, Trigger } = item
  return (
    <div
      key={`${JSON.stringify(item.properties ?? {})}${open}`}
      className="relative inline-flex"
      {...variant(
        { ...item.properties, Open: open },
        {
          state: item.state,
          element: `${item.namespace}.Root`,
          behaviour: { values: { open: OPEN, ...item.values }, states: item.states }
        }
      )}
    >
      {/* A disabled root disables its trigger, as a select's does, beyond the marks around it. */}
      <Root open={open === 'On'} disabled={item.state === 'Disabled'} {...marksParts()}>
        {item.ownTrigger ? (
          <Trigger>{item.trigger}</Trigger>
        ) : (
          <Trigger asChild>
            <div className="inline-flex">{item.trigger}</div>
          </Trigger>
        )}
        {item.content(item.place ?? BELOW)}
      </Root>
    </div>
  )
}

/** An overlay's set: closed and open side by side, in cells that hold what it opens. */
const CLOSED_AND_OPEN: Pick<SetDrawing, 'rows' | 'columns'> = {
  rows: ['Default'],
  columns: ['Closed', 'Open']
}

/** An overlay drawn closed and open. */
const openAndClosed = (marks: KitMarks, item: Overlay) =>
  OFF_ON.map((open) => overlay(marks, open, item))

export const OVERLAY_SETS: Record<string, DrawSet> = {
  tooltip: (ui, marks) => {
    const Button = ui('Button', 'button')
    const TooltipContent = ui('TooltipContent')
    return {
      ...CLOSED_AND_OPEN,
      cell: { width: 200, height: 120 },
      align: 'center',
      variants: openAndClosed(marks, {
        namespace: 'Tooltip',
        Root: ui('Tooltip'),
        Trigger: ui('TooltipTrigger'),
        trigger: <Button variant="outline">Hover</Button>,
        content: (place) => <TooltipContent className={place}>Add to library</TooltipContent>,
        place: ABOVE
      })
    }
  },
  popover: (ui, marks) => {
    const Button = ui('Button', 'button')
    const PopoverContent = ui('PopoverContent')
    const PopoverHeader = ui('PopoverHeader')
    const PopoverTitle = ui('PopoverTitle')
    const PopoverDescription = ui('PopoverDescription')
    return {
      ...CLOSED_AND_OPEN,
      cell: { width: 320, height: 160 },
      align: 'start',
      variants: openAndClosed(marks, {
        namespace: 'Popover',
        Root: ui('Popover'),
        Trigger: ui('PopoverTrigger'),
        trigger: <Button variant="outline">Open popover</Button>,
        content: (place) => (
          <PopoverContent className={place}>
            <PopoverHeader>
              <PopoverTitle>Dimensions</PopoverTitle>
              <PopoverDescription>Set the dimensions for the layer.</PopoverDescription>
            </PopoverHeader>
          </PopoverContent>
        )
      })
    }
  },
  'hover-card': (ui, marks) => {
    const Button = ui('Button', 'button')
    const HoverCardContent = ui('HoverCardContent')
    return {
      ...CLOSED_AND_OPEN,
      cell: { width: 340, height: 190 },
      align: 'start',
      variants: openAndClosed(marks, {
        namespace: 'HoverCard',
        Root: ui('HoverCard'),
        Trigger: ui('HoverCardTrigger'),
        trigger: <Button variant="link">@nextjs</Button>,
        content: (place) => (
          <HoverCardContent className={`flex flex-col gap-1 ${place}`}>
            <h4 className="font-semibold">@nextjs</h4>
            <p>The React Framework – created and maintained by @vercel.</p>
            <span className="text-xs text-muted-foreground">Joined December 2021</span>
          </HoverCardContent>
        )
      })
    }
  },
  'dropdown-menu': (ui, marks) => {
    const Button = ui('Button', 'button')
    const DropdownMenuContent = ui('DropdownMenuContent')
    const DropdownMenuLabel = ui('DropdownMenuLabel')
    const DropdownMenuGroup = ui('DropdownMenuGroup')
    const DropdownMenuItem = ui('DropdownMenuItem')
    const DropdownMenuSeparator = ui('DropdownMenuSeparator')
    const DropdownMenuShortcut = ui('DropdownMenuShortcut')
    return {
      ...CLOSED_AND_OPEN,
      cell: { width: 260, height: 270 },
      align: 'start',
      variants: openAndClosed(marks, {
        namespace: 'DropdownMenu',
        Root: ui('DropdownMenu'),
        Trigger: ui('DropdownMenuTrigger'),
        trigger: <Button variant="outline">Open</Button>,
        content: (place) => (
          <DropdownMenuContent className={`w-56 ${place}`}>
            <DropdownMenuLabel>My Account</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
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
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive">Log out</DropdownMenuItem>
          </DropdownMenuContent>
        )
      })
    }
  },
  select: (ui, marks) => {
    const SelectTrigger = ui('SelectTrigger')
    const SelectValue = ui('SelectValue')
    const SelectContent = ui('SelectContent')
    const SelectGroup = ui('SelectGroup')
    const SelectLabel = ui('SelectLabel')
    const SelectItem = ui('SelectItem')
    // The trigger shows the chosen fruit, as the select's value.
    const Trigger = ({ children, ...props }: KitComponentProps) => (
      <SelectTrigger className="w-48" {...props}>
        {children}
      </SelectTrigger>
    )
    return {
      // A row of states closed, then open, its list drawn below the trigger.
      rows: ['Closed', 'Open'],
      cell: { width: 208, height: 232 },
      align: 'start',
      variants: OFF_ON.flatMap((open) =>
        STATES.map((state) =>
          overlay(marks, open, {
            namespace: 'Select',
            Root: ui('Select'),
            Trigger,
            trigger: <SelectValue placeholder="Select a fruit" {...marks.text('Value')} />,
            content: (place) => (
              <SelectContent position="popper" className={`w-48 ${place}`}>
                <SelectGroup>
                  <SelectLabel>Fruits</SelectLabel>
                  {FRUITS.map((fruit) => (
                    <SelectItem key={fruit} value={fruit}>
                      {fruit}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            ),
            ownTrigger: true,
            properties: { State: state },
            state,
            values: { value: 'Value' },
            states: 'State'
          })
        )
      )
    }
  },
  dialog: (ui, marks) => {
    const Button = ui('Button', 'button')
    const DialogContent = ui('DialogContent')
    const DialogHeader = ui('DialogHeader')
    const DialogTitle = ui('DialogTitle')
    const DialogDescription = ui('DialogDescription')
    const DialogFooter = ui('DialogFooter')
    return {
      ...CLOSED_AND_OPEN,
      cell: { width: 420, height: 260 },
      align: 'start',
      variants: openAndClosed(marks, {
        namespace: 'Dialog',
        Root: ui('Dialog'),
        Trigger: ui('DialogTrigger'),
        trigger: <Button variant="outline">Edit profile</Button>,
        content: (place) => (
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
        )
      })
    }
  },
  // A sheet is a dialog that slides in from a side of the screen.
  sheet: (ui, marks) => {
    const Button = ui('Button', 'button')
    const SheetContent = ui('SheetContent')
    const SheetHeader = ui('SheetHeader')
    const SheetTitle = ui('SheetTitle')
    const SheetDescription = ui('SheetDescription')
    return {
      rows: SHEET_SIDES.map(([side]) => side.charAt(0).toUpperCase() + side.slice(1)),
      columns: ['Closed', 'Open'],
      cell: { width: 520, height: 360 },
      align: 'start',
      variants: SHEET_SIDES.flatMap(([side, width]) =>
        OFF_ON.map((open) =>
          overlay(marks, open, {
            namespace: 'Dialog',
            Root: ui('Sheet'),
            Trigger: ui('SheetTrigger'),
            trigger: <Button variant="outline">Open</Button>,
            content: (place) => (
              <SheetContent side={side} className={`${width} ${place}`}>
                <SheetHeader>
                  <SheetTitle>Edit profile</SheetTitle>
                  <SheetDescription>
                    Make changes to your profile here. Click save when you&apos;re done.
                  </SheetDescription>
                </SheetHeader>
              </SheetContent>
            ),
            properties: { Side: side.charAt(0).toUpperCase() + side.slice(1) }
          })
        )
      )
    }
  }
}
