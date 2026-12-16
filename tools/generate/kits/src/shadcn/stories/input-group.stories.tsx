/** @jsxImportSource react */
import { ui } from './support'

const InputGroup = ui('input-group', 'InputGroup')
const InputGroupAddon = ui('input-group', 'InputGroupAddon')
const InputGroupText = ui('input-group', 'InputGroupText')
const InputGroupInput = ui('input-group', 'InputGroupInput')

export default { title: 'shadcn/Input Group' }

/** Input Group, as one variant. */
export const Default = {
  parameters: { openpencil: {} },
  render: () => (
    <InputGroup className="w-80">
      <InputGroupAddon>
        <InputGroupText>https://</InputGroupText>
      </InputGroupAddon>
      <InputGroupInput placeholder="example.com" />
      <InputGroupAddon align="inline-end">
        <InputGroupText>.com</InputGroupText>
      </InputGroupAddon>
    </InputGroup>
  )
}
