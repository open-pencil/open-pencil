import { describe, expect, test } from 'bun:test'

import { isSafeThemeClass, themeClasses } from '@/app/shell/theme/classes/candidates'

describe('theme classes', () => {
  test('collects every class of slots, variants for whole components or slots, and compounds', () => {
    const classes = themeClasses({
      button: {
        slots: { base: 'rounded-full  font-semibold' },
        compoundVariants: [{ size: 'sm', class: { base: 'shadow-sm' } }]
      },
      // A theme without slots takes a variant's classes whole.
      input: { variants: { size: { sm: 'h-8 px-4' } } },
      tooltip: { variants: {}, slots: { content: 'rounded-lg' } },
      dialog: { variants: { size: { sm: { content: 'max-w-sm' } } } }
    })
    expect([...classes].sort()).toEqual(
      ['font-semibold', 'h-8', 'max-w-sm', 'px-4', 'rounded-full', 'rounded-lg', 'shadow-sm'].sort()
    )
  })

  test('refuses classes that load something or hide it behind an escape', () => {
    expect(isSafeThemeClass('bg-accent/20')).toBe(true)
    expect(isSafeThemeClass('data-[state=open]:ring-2')).toBe(true)
    for (const name of ['bg-[url(x)]', 'bg-[URL(x)]', '[mask:image-set(x)]', 'bg-[u\\72l(x)]']) {
      expect(isSafeThemeClass(name)).toBe(false)
    }
  })
})
