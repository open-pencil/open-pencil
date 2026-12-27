/** @jsxImportSource react */
import { ui } from './support'

const Progress = ui('progress', 'Progress')

export default { title: 'shadcn/Progress' }

/** A progress bar at 60, which behaves as Radix's. */
export const Default = {
  parameters: {
    openpencil: { behaviour: { numbers: { value: { default: 60 } } }, reka: 'Progress' }
  },
  render: () => <Progress value={60} className="w-60" />
}
