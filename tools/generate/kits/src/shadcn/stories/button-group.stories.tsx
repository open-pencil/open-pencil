/** @jsxImportSource react */
import { type Args, choice, ui } from './support'

const ButtonGroup = ui('button-group', 'ButtonGroup')
const Button = ui('button', 'Button')

export default {
  title: 'shadcn/Button Group',
  argTypes: { orientation: choice(['horizontal', 'vertical']) },
  args: { orientation: 'horizontal' }
}

/** A group of buttons in each orientation. */
export const Variants = {
  parameters: { openpencil: { variants: { orientation: 'Orientation' } } },
  render: (args: Args) => (
    <ButtonGroup orientation={args.orientation}>
      {['Archive', 'Report', 'Snooze'].map((label) => (
        <Button key={label} variant="outline">
          {label}
        </Button>
      ))}
    </ButtonGroup>
  )
}
