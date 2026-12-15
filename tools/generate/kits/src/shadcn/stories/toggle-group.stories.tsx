/** @jsxImportSource react */
import { STATES } from '../variants'
import { type Args, binary, ui } from './support'

const ToggleGroup = ui('toggle-group', 'ToggleGroup')
const ToggleGroupItem = ui('toggle-group', 'ToggleGroupItem')

const OPTIONS = ['Bold', 'Italic', 'Underline']

export default { title: 'shadcn/Toggle Group', args: { pressed: false, disabled: false } }

/** An item off and on, in every state, in a group of its own that draws no box. */
export const Item = {
  parameters: {
    openpencil: {
      set: 'Toggle Group Item',
      variants: { pressed: 'Pressed' },
      states: STATES,
      behaviour: binary('Pressed'),
      reka: 'ToggleGroup.Item',
      root: '[data-slot=toggle-group-item]',
      text: { Label: 'span' },
      cell: { width: 112, height: 48 }
    }
  },
  render: (args: Args) => (
    <ToggleGroup
      type="single"
      className="contents"
      defaultValue={args.pressed ? 'item' : undefined}
    >
      <ToggleGroupItem value="item" disabled={args.disabled}>
        <span>Item</span>
      </ToggleGroupItem>
    </ToggleGroup>
  )
}

/** A group of items, each an instance of the item set, pressed as the group presses it. */
export const Group = {
  parameters: {
    openpencil: {
      behaviour: {},
      reka: 'ToggleGroup',
      text: { Label: '[data-slot=toggle-group-item] > span' },
      instances: [
        {
          selector: '[data-slot=toggle-group-item]',
          of: 'Toggle Group Item',
          variant: {
            Pressed: { attribute: 'data-state', values: { on: 'On', off: 'Off' } },
            State: 'Default'
          }
        }
      ]
    }
  },
  render: () => (
    <ToggleGroup type="single" defaultValue="Bold">
      {OPTIONS.map((option) => (
        <ToggleGroupItem key={option} value={option}>
          <span>{option}</span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
