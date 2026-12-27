/** @jsxImportSource react */
import { ui } from './support'

const Kbd = ui('kbd', 'Kbd')

export default { title: 'shadcn/Kbd' }

/** Kbd, as one variant. */
export const Default = {
  parameters: { openpencil: {} },
  render: () => <Kbd>⌘K</Kbd>
}
