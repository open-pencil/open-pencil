import { forwardRef } from 'react'

const Forwarded = forwardRef<HTMLSpanElement, { text: string }>(({ text }, ref) => (
  <span ref={ref}>{text}</span>
))

export { Forwarded }

export default Forwarded
