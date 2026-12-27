/** @jsxImportSource react */
import { ui } from './support'

const Empty = ui('empty', 'Empty')
const EmptyHeader = ui('empty', 'EmptyHeader')
const EmptyTitle = ui('empty', 'EmptyTitle')
const EmptyDescription = ui('empty', 'EmptyDescription')
const EmptyContent = ui('empty', 'EmptyContent')
const Button = ui('button', 'Button')

export default { title: 'shadcn/Empty' }

/** Empty, as one variant. */
export const Default = {
  parameters: { openpencil: {} },
  render: () => (
    <Empty className="w-96 border">
      <EmptyHeader>
        <EmptyTitle>No Projects Yet</EmptyTitle>
        <EmptyDescription>
          You haven&apos;t created any projects yet. Get started by creating your first project.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button>Create Project</Button>
      </EmptyContent>
    </Empty>
  )
}
