/** @jsxImportSource react */
import { ui } from './support'

const Card = ui('card', 'Card')
const CardHeader = ui('card', 'CardHeader')
const CardTitle = ui('card', 'CardTitle')
const CardDescription = ui('card', 'CardDescription')
const CardContent = ui('card', 'CardContent')

export default { title: 'shadcn/Card' }

/** Card, as one variant. */
export const Default = {
  parameters: { openpencil: {} },
  render: () => (
    <Card className="w-80">
      <CardHeader>
        <CardTitle>Card Title</CardTitle>
        <CardDescription>Card Description</CardDescription>
      </CardHeader>
      <CardContent>
        <p>Card Content</p>
      </CardContent>
    </Card>
  )
}
