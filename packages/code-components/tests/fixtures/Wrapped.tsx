import { memo } from 'react'

interface WrappedProps {
  open?: true
  closed: false
  size?: string | number
  width?: number | 'auto'
  tags?: string | string[]
  owner: { name: string; onOpen?: () => void }
  rows?: { name: string }[]
  box?: { width: number } | null
}

export function Wrapped({
  open,
  closed,
  size = 'md',
  width = 2,
  tags = ['new'],
  owner,
  rows,
  box
}: WrappedProps) {
  return (
    <span data-open={open} data-closed={closed} data-size={size} style={{ width }}>
      {tags}
      {owner.name}
      {rows?.length}
      {box?.width}
    </span>
  )
}

const Remembered = memo(Wrapped)

export default Remembered
