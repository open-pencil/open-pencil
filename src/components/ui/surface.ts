import { tv, twMerge } from 'tailwind-variants'

const surface = tv({
  base: 'border border-border bg-panel',
  variants: {
    elevation: {
      md: 'shadow-md',
      lg: 'shadow-lg',
      xl: 'shadow-xl',
      overlay: 'shadow-[0_8px_30px_rgb(0_0_0/0.4)]'
    },
    radius: {
      md: 'rounded-md',
      lg: 'rounded-lg',
      xl: 'rounded-xl'
    },
    padding: {
      none: '',
      sm: 'p-1',
      md: 'p-2',
      lg: 'p-3'
    }
  },
  defaultVariants: {
    elevation: 'lg',
    radius: 'lg',
    padding: 'sm'
  }
})

export function useSurfaceUI(options?: {
  elevation?: 'md' | 'lg' | 'xl' | 'overlay'
  radius?: 'md' | 'lg' | 'xl'
  padding?: 'none' | 'sm' | 'md' | 'lg'
  ui?: { base?: string }
}) {
  return {
    base: twMerge(surface(options), options?.ui?.base)
  }
}
