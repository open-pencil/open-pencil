/** @jsxImportSource react */
import { ui } from './support'

const Table = ui('table', 'Table')
const TableHeader = ui('table', 'TableHeader')
const TableBody = ui('table', 'TableBody')
const TableRow = ui('table', 'TableRow')
const TableHead = ui('table', 'TableHead')
const TableCell = ui('table', 'TableCell')

const INVOICES = [
  ['INV001', 'Paid', 'Credit Card', '$250.00'],
  ['INV002', 'Pending', 'PayPal', '$150.00'],
  ['INV003', 'Unpaid', 'Bank Transfer', '$350.00']
]

export default { title: 'shadcn/Table' }

/** A table of invoices, as one variant. */
export const Default = {
  parameters: { openpencil: {} },
  render: () => (
    <div className="w-[480px]">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Invoice</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Method</TableHead>
            <TableHead className="text-right">Amount</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {INVOICES.map(([invoice, status, method, amount]) => (
            <TableRow key={invoice}>
              <TableCell className="font-medium">{invoice}</TableCell>
              <TableCell>{status}</TableCell>
              <TableCell>{method}</TableCell>
              <TableCell className="text-right">{amount}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
