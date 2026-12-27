/** @jsxImportSource react */
import { ui } from './support'

const Breadcrumb = ui('breadcrumb', 'Breadcrumb')
const BreadcrumbList = ui('breadcrumb', 'BreadcrumbList')
const BreadcrumbItem = ui('breadcrumb', 'BreadcrumbItem')
const BreadcrumbLink = ui('breadcrumb', 'BreadcrumbLink')
const BreadcrumbPage = ui('breadcrumb', 'BreadcrumbPage')
const BreadcrumbSeparator = ui('breadcrumb', 'BreadcrumbSeparator')

export default { title: 'shadcn/Breadcrumb' }

/** Breadcrumb, as one variant. */
export const Default = {
  parameters: { openpencil: {} },
  render: () => (
    <Breadcrumb>
      <BreadcrumbList>
        <BreadcrumbItem>
          <BreadcrumbLink href="#">Home</BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem>
          <BreadcrumbLink href="#">Components</BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem>
          <BreadcrumbPage>Breadcrumb</BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  )
}
