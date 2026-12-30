/** @jsxImportSource react */
import { ui } from './support'

const Pagination = ui('pagination', 'Pagination')
const PaginationContent = ui('pagination', 'PaginationContent')
const PaginationItem = ui('pagination', 'PaginationItem')
const PaginationLink = ui('pagination', 'PaginationLink')
const PaginationPrevious = ui('pagination', 'PaginationPrevious')
const PaginationNext = ui('pagination', 'PaginationNext')
const PaginationEllipsis = ui('pagination', 'PaginationEllipsis')

export default { title: 'shadcn/Pagination' }

/** Pagination, as one variant. */
export const Default = {
  parameters: { openpencil: {} },
  render: () => (
    <Pagination className="w-fit">
      <PaginationContent>
        <PaginationItem>
          <PaginationPrevious href="#" />
        </PaginationItem>
        {[1, 2, 3].map((page) => (
          <PaginationItem key={page}>
            <PaginationLink href="#" isActive={page === 2}>
              {page}
            </PaginationLink>
          </PaginationItem>
        ))}
        <PaginationItem>
          <PaginationEllipsis />
        </PaginationItem>
        <PaginationItem>
          <PaginationNext href="#" />
        </PaginationItem>
      </PaginationContent>
    </Pagination>
  )
}
