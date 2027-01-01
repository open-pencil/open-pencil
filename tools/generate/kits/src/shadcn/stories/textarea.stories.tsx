/** @jsxImportSource react */
import { STATES } from '../variants'
import { type Args, ui } from './support'

const Textarea = ui('textarea', 'Textarea')

export default { title: 'shadcn/Textarea', args: { filled: false, disabled: false } }

/**
 * A field empty and filled, in every state: one Value text, drawn as the empty field's placeholder
 * and as typed in the filled one, as a set's variants share their text properties.
 */
export const Variants = {
  parameters: {
    openpencil: {
      variants: { filled: 'Filled' },
      states: STATES,
      behaviour: {
        values: { value: 'Value', filled: { property: 'Filled', on: 'On', off: 'Off' } },
        states: 'State'
      },
      element: 'Textarea.Root',
      text: { Value: 'textarea' },
      cell: { width: 248, height: 96 }
    }
  },
  render: (args: Args) => (
    <Textarea
      placeholder="Type your message here."
      // Written as the markup's value, which a drawn field shows; a page never edits it.
      {...(args.filled ? { value: 'Type your message here.', readOnly: true } : {})}
      className="w-60"
      disabled={args.disabled}
    />
  )
}
