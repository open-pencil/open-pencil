/** @jsxImportSource react */
import { STATES } from '../variants'
import { type Args, binary, ui } from './support'

const RadioGroup = ui('radio-group', 'RadioGroup')
const RadioGroupItem = ui('radio-group', 'RadioGroupItem')

const OPTIONS = ['Default', 'Comfortable', 'Compact']

export default { title: 'shadcn/Radio Group', args: { checked: false, disabled: false } }

/**
 * A radio off and on, in every state: a radio is checked by the group it is in, so each variant
 * has a group of its own that draws no box.
 */
export const Radio = {
  parameters: {
    openpencil: {
      set: 'Radio',
      variants: { checked: 'Checked' },
      states: STATES,
      behaviour: binary('Checked'),
      reka: 'RadioGroup.Item',
      root: '[data-slot=radio-group-item]',
      cell: { width: 96, height: 40 }
    }
  },
  render: (args: Args) => (
    <RadioGroup className="contents" defaultValue={args.checked ? 'item' : undefined}>
      <RadioGroupItem value="item" disabled={args.disabled} />
    </RadioGroup>
  )
}

/** A group of radios, each an instance of the Radio set, checked as the group checks it. */
export const Group = {
  parameters: {
    openpencil: {
      behaviour: {},
      reka: 'RadioGroup',
      instances: [
        {
          selector: '[data-slot=radio-group-item]',
          of: 'Radio',
          variant: {
            Checked: { attribute: 'data-state', values: { checked: 'On', unchecked: 'Off' } },
            State: 'Default'
          }
        }
      ]
    }
  },
  render: () => (
    <RadioGroup defaultValue="Comfortable">
      {OPTIONS.map((option) => (
        <RadioGroupItem key={option} value={option} />
      ))}
    </RadioGroup>
  )
}
