/** @jsxImportSource react */
import { ui } from './support'

const Field = ui('field', 'Field')
const FieldLabel = ui('field', 'FieldLabel')
const FieldDescription = ui('field', 'FieldDescription')
const Input = ui('input', 'Input')

export default { title: 'shadcn/Field' }

/** Field, as one variant. */
export const Default = {
  parameters: { openpencil: {} },
  render: () => (
    <Field className="w-80">
      <FieldLabel htmlFor="username">Username</FieldLabel>
      <Input id="username" placeholder="Max Leiter" />
      <FieldDescription>Choose a unique username for your account.</FieldDescription>
    </Field>
  )
}
