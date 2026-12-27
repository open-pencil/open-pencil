/** @jsxImportSource react */
import { ALERT_STYLES } from '../variants'
import { type Args, choice, ui } from './support'

const Alert = ui('alert', 'Alert')
const AlertTitle = ui('alert', 'AlertTitle')
const AlertDescription = ui('alert', 'AlertDescription')

export default {
  title: 'shadcn/Alert',
  argTypes: { variant: choice(ALERT_STYLES) },
  args: { variant: 'default' }
}

/** An alert in each variant. */
export const Variants = {
  parameters: { openpencil: { variants: { variant: 'Variant' } } },
  render: (args: Args) => (
    <Alert variant={args.variant} className="w-96">
      <AlertTitle>Heads up!</AlertTitle>
      <AlertDescription>You can add components to your app.</AlertDescription>
    </Alert>
  )
}
