/** @jsxImportSource react */
import { Overlay, overlaySet } from './overlay'
import { type Args, ui } from './support'

const Button = ui('button', 'Button')
const DropdownMenu = ui('dropdown-menu', 'DropdownMenu')
const DropdownMenuTrigger = ui('dropdown-menu', 'DropdownMenuTrigger')
const DropdownMenuContent = ui('dropdown-menu', 'DropdownMenuContent')
const DropdownMenuLabel = ui('dropdown-menu', 'DropdownMenuLabel')
const DropdownMenuGroup = ui('dropdown-menu', 'DropdownMenuGroup')
const DropdownMenuItem = ui('dropdown-menu', 'DropdownMenuItem')
const DropdownMenuSeparator = ui('dropdown-menu', 'DropdownMenuSeparator')
const DropdownMenuShortcut = ui('dropdown-menu', 'DropdownMenuShortcut')

const ITEMS = [
  ['Profile', '⇧⌘P'],
  ['Billing', '⌘B'],
  ['Settings', '⌘S']
]

export default { title: 'shadcn/Dropdown Menu', args: { open: false } }

/** A menu closed and open, its items below the trigger. */
export const Variants = {
  parameters: overlaySet('DropdownMenu', { width: 260, height: 270 }),
  render: (args: Args) => (
    <Overlay
      Root={DropdownMenu}
      Trigger={DropdownMenuTrigger}
      trigger={<Button variant="outline">Open</Button>}
      content={(place) => (
        <DropdownMenuContent className={`w-56 ${place}`}>
          <DropdownMenuLabel>My Account</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            {ITEMS.map(([item, shortcut]) => (
              <DropdownMenuItem key={item}>
                {item}
                <DropdownMenuShortcut>{shortcut}</DropdownMenuShortcut>
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive">Log out</DropdownMenuItem>
        </DropdownMenuContent>
      )}
      open={args.open === true}
    />
  )
}
