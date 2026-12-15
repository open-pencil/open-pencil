/** @jsxImportSource react */
import { ui } from './support'

const Label = ui('label', 'Label')

export default { title: 'shadcn/Label' }

/** A label, as one variant. */
export const Default = {
  parameters: { openpencil: {} },
  render: () => <Label>Email</Label>
}
