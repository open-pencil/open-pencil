import type { ComponentProps, ReactNode } from 'react'

const SIZES = { sm: 'h-8', lg: 'h-10' }

type Variants<T> = { [K in keyof T]?: keyof T[K] | null }

interface ButtonProps extends ComponentProps<'button'>, Variants<{ size: typeof SIZES }> {
  label: string
  tone?: 'plain' | 'loud'
  count?: number
  busy?: boolean
  tags?: string[]
  icon?: ReactNode
  onPress?: (label: string) => void
}

export function Button({
  label,
  tone = 'plain',
  count = 2,
  busy,
  tags = ['new'],
  children
}: ButtonProps) {
  return (
    <button data-tone={tone} aria-busy={busy}>
      {label}
      {count}
      {tags.length}
      {children}
    </button>
  )
}

export function Badge({ text }: { text: string }) {
  return <span>{text}</span>
}

export const SETTINGS = { dense: true }

function Label({ text, strong = false }: { text: string; strong?: boolean }) {
  return strong ? <strong>{text}</strong> : <span>{text}</span>
}

export { Label as Caption }

export default Badge
