/** @jsxImportSource react */
import { ui } from './support'

const Separator = ui('separator', 'Separator')

export default { title: 'shadcn/Separator' }

/** Separator, horizontal. */
export const Default = {
  parameters: { openpencil: { properties: { Orientation: 'Horizontal' } } },
  render: () => <Separator className="w-60" />
}
