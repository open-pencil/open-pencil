/** @jsxImportSource react */
import { STATES } from '../variants'
import { Overlay, OPEN } from './overlay'
import { type Args, ui } from './support'

const Select = ui('select', 'Select')
const SelectTrigger = ui('select', 'SelectTrigger')
const SelectValue = ui('select', 'SelectValue')
const SelectContent = ui('select', 'SelectContent')
const SelectGroup = ui('select', 'SelectGroup')
const SelectLabel = ui('select', 'SelectLabel')
const SelectItem = ui('select', 'SelectItem')

const FRUITS = ['Apple', 'Banana', 'Blueberry', 'Grapes']

export default { title: 'shadcn/Select', args: { open: false, disabled: false } }

/**
 * A select in every state, a row closed and a row open, its list drawn below the trigger, which
 * shows the chosen fruit as the select's value.
 */
export const Variants = {
  parameters: {
    openpencil: {
      variants: { open: 'Open' },
      states: STATES,
      order: ['State', 'Open'],
      behaviour: { values: { open: OPEN, value: 'Value' }, states: 'State' },
      element: 'Select.Root',
      reka: 'Select',
      text: { Value: '[data-slot=select-value]' },
      cell: { width: 208, height: 232 },
      align: 'start'
    }
  },
  render: (args: Args) => (
    <Overlay
      Root={Select}
      Trigger={({ children, ...props }) => (
        <SelectTrigger className="w-48" {...props}>
          {children}
        </SelectTrigger>
      )}
      trigger={<SelectValue placeholder="Select a fruit" />}
      ownTrigger
      content={(place) => (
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
      )}
      open={args.open === true}
      disabled={args.disabled === true}
    />
  )
}
