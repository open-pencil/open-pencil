/** @jsxImportSource react */
/**
 * shadcn/ui's components that show content or lay it out as sets of their variants.
 */
import {
  ALERT_STYLES,
  AVATAR_SIZES,
  BADGE_STYLES,
  ITEM_STYLES,
  named,
  SPINNER_SIZES
} from '../variants'
import { type DrawSet } from './drawing'

export const CONTENT_SETS: Record<string, DrawSet> = {
  item: (ui, { variant }) => {
    const Item = ui('Item')
    const ItemContent = ui('ItemContent')
    const ItemTitle = ui('ItemTitle')
    const ItemDescription = ui('ItemDescription')
    const ItemActions = ui('ItemActions')
    const Button = ui('Button', 'button')
    return {
      variants: ITEM_STYLES.map((style) => (
        <Item key={style} variant={style} className="w-96" {...variant({ Variant: named(style) })}>
          <ItemContent>
            <ItemTitle>Basic Item</ItemTitle>
            <ItemDescription>A simple item with title and description.</ItemDescription>
          </ItemContent>
          <ItemActions>
            <Button variant="outline" size="sm">
              Action
            </Button>
          </ItemActions>
        </Item>
      ))
    }
  },
  empty: (ui, { variant }) => {
    const Empty = ui('Empty')
    const EmptyHeader = ui('EmptyHeader')
    const EmptyTitle = ui('EmptyTitle')
    const EmptyDescription = ui('EmptyDescription')
    const EmptyContent = ui('EmptyContent')
    const Button = ui('Button', 'button')
    return {
      variants: [
        <Empty key="empty" className="w-96 border" {...variant({ Type: 'Default' })}>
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
      ]
    }
  },
  field: (ui, { variant }) => {
    const Field = ui('Field')
    const FieldLabel = ui('FieldLabel')
    const FieldDescription = ui('FieldDescription')
    const Input = ui('Input', 'input')
    return {
      variants: [
        <Field key="field" className="w-80" {...variant({ Type: 'Default' })}>
          <FieldLabel htmlFor="username">Username</FieldLabel>
          <Input id="username" placeholder="Max Leiter" />
          <FieldDescription>Choose a unique username for your account.</FieldDescription>
        </Field>
      ]
    }
  },
  'input-group': (ui, { variant }) => {
    const InputGroup = ui('InputGroup')
    const InputGroupAddon = ui('InputGroupAddon')
    const InputGroupText = ui('InputGroupText')
    const InputGroupInput = ui('InputGroupInput')
    return {
      variants: [
        <InputGroup key="group" className="w-80" {...variant({ Type: 'Default' })}>
          <InputGroupAddon>
            <InputGroupText>https://</InputGroupText>
          </InputGroupAddon>
          <InputGroupInput placeholder="example.com" />
          <InputGroupAddon align="inline-end">
            <InputGroupText>.com</InputGroupText>
          </InputGroupAddon>
        </InputGroup>
      ]
    }
  },
  'button-group': (ui, { variant }) => {
    const ButtonGroup = ui('ButtonGroup')
    const Button = ui('Button', 'button')
    return {
      variants: ['horizontal', 'vertical'].map((orientation) => (
        <ButtonGroup
          key={orientation}
          orientation={orientation}
          {...variant({ Orientation: named(orientation) })}
        >
          {['Archive', 'Report', 'Snooze'].map((label) => (
            <Button key={label} variant="outline">
              {label}
            </Button>
          ))}
        </ButtonGroup>
      ))
    }
  },
  breadcrumb: (ui, { variant }) => {
    const Breadcrumb = ui('Breadcrumb')
    const BreadcrumbList = ui('BreadcrumbList')
    const BreadcrumbItem = ui('BreadcrumbItem')
    const BreadcrumbLink = ui('BreadcrumbLink')
    const BreadcrumbPage = ui('BreadcrumbPage')
    const BreadcrumbSeparator = ui('BreadcrumbSeparator')
    return {
      variants: [
        <Breadcrumb key="breadcrumb" {...variant({ Type: 'Default' })}>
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
      ]
    }
  },
  pagination: (ui, { variant }) => {
    const Pagination = ui('Pagination')
    const PaginationContent = ui('PaginationContent')
    const PaginationItem = ui('PaginationItem')
    const PaginationLink = ui('PaginationLink')
    const PaginationPrevious = ui('PaginationPrevious')
    const PaginationNext = ui('PaginationNext')
    const PaginationEllipsis = ui('PaginationEllipsis')
    return {
      variants: [
        <Pagination key="pagination" className="w-fit" {...variant({ Type: 'Default' })}>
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
      ]
    }
  },
  table: (ui, { variant }) => {
    const Table = ui('Table')
    const TableHeader = ui('TableHeader')
    const TableBody = ui('TableBody')
    const TableRow = ui('TableRow')
    const TableHead = ui('TableHead')
    const TableCell = ui('TableCell')
    const invoices = [
      ['INV001', 'Paid', 'Credit Card', '$250.00'],
      ['INV002', 'Pending', 'PayPal', '$150.00'],
      ['INV003', 'Unpaid', 'Bank Transfer', '$350.00']
    ]
    return {
      variants: [
        <div key="table" className="w-[480px]" {...variant({ Type: 'Default' })}>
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
              {invoices.map(([invoice, status, method, amount]) => (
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
      ]
    }
  },
  spinner: (ui, { variant }) => {
    const Spinner = ui('Spinner')
    return {
      variants: SPINNER_SIZES.map(([size, className]) => (
        <Spinner key={size} className={className} {...variant({ Size: size })} />
      ))
    }
  },
  badge: (ui, { variant }) => {
    const Badge = ui('Badge')
    return {
      variants: BADGE_STYLES.map((style) => (
        <Badge key={style} variant={style} {...variant({ Variant: named(style) })}>
          Badge
        </Badge>
      ))
    }
  },
  label: (ui, { variant }) => {
    const Label = ui('Label')
    return {
      variants: [
        <Label key="label" {...variant({ Type: 'Default' })}>
          Email
        </Label>
      ]
    }
  },
  kbd: (ui, { variant }) => {
    const Kbd = ui('Kbd')
    return {
      variants: [
        <Kbd key="kbd" {...variant({ Type: 'Default' })}>
          ⌘K
        </Kbd>
      ]
    }
  },
  separator: (ui, { variant }) => {
    const Separator = ui('Separator')
    return {
      variants: [
        <Separator key="separator" className="w-60" {...variant({ Orientation: 'Horizontal' })} />
      ]
    }
  },
  skeleton: (ui, { variant }) => {
    const Skeleton = ui('Skeleton')
    return {
      variants: [<Skeleton key="skeleton" className="h-4 w-60" {...variant({ Type: 'Line' })} />]
    }
  },
  avatar: (ui, { variant }) => {
    const Avatar = ui('Avatar')
    const AvatarFallback = ui('AvatarFallback')
    return {
      variants: AVATAR_SIZES.map((size) => (
        <Avatar key={size} size={size} {...variant({ Size: named(size) })}>
          <AvatarFallback>CN</AvatarFallback>
        </Avatar>
      ))
    }
  },
  alert: (ui, { variant }) => {
    const Alert = ui('Alert')
    const AlertTitle = ui('AlertTitle')
    const AlertDescription = ui('AlertDescription')
    return {
      variants: ALERT_STYLES.map((style) => (
        <Alert key={style} variant={style} className="w-96" {...variant({ Variant: named(style) })}>
          <AlertTitle>Heads up!</AlertTitle>
          <AlertDescription>You can add components to your app.</AlertDescription>
        </Alert>
      ))
    }
  },
  card: (ui, { variant }) => {
    const Card = ui('Card')
    const CardHeader = ui('CardHeader')
    const CardTitle = ui('CardTitle')
    const CardDescription = ui('CardDescription')
    const CardContent = ui('CardContent')
    return {
      variants: [
        <Card key="card" className="w-80" {...variant({ Type: 'Default' })}>
          <CardHeader>
            <CardTitle>Card Title</CardTitle>
            <CardDescription>Card Description</CardDescription>
          </CardHeader>
          <CardContent>
            <p>Card Content</p>
          </CardContent>
        </Card>
      ]
    }
  }
}
