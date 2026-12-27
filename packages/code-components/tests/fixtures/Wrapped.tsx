import { memo } from 'react'

interface WrappedProps {
  open?: true
  closed: false
  size?: string | number
  width?: number | 'auto'
  tags?: string | string[]
}

export function Wrapped({ open, closed, size = 'md', width = 2, tags = ['new'] }: WrappedProps) {
  return (
    <span data-open={open} data-closed={closed} data-size={size} style={{ width }}>
      {tags}
    </span>
  )
}

const Remembered = memo(Wrapped)

export default Remembered
