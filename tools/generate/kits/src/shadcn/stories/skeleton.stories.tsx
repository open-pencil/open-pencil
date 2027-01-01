/** @jsxImportSource react */
import { ui } from './support'

const Skeleton = ui('skeleton', 'Skeleton')

export default { title: 'shadcn/Skeleton' }

/** Skeleton, a line. */
export const Default = {
  parameters: { openpencil: { properties: { Type: 'Line' } } },
  render: () => <Skeleton className="h-4 w-60" />
}
