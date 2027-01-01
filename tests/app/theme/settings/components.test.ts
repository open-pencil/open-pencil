import { describe, expect, test } from 'bun:test'

import { reactive } from 'vue'

import {
  componentFields,
  setSlotClasses,
  setThemedDefault,
  setVariantClasses,
  slotClasses,
  themedDefault,
  variantClasses
} from '@/app/shell/theme/settings/components'

describe('the component fields of the theme editor', () => {
  test('a slotted theme offers its slots and, for each variant value, the slots that value styles', () => {
    const fields = componentFields('dialog')
    expect(fields.slotted).toBe(true)
    expect(fields.slots.map((field) => field.slot)).toContain('footer')
    const size = fields.variants.find((variant) => variant.name === 'size')
    expect(size?.defaultValue).toBe('md')
    expect(size?.values.find((value) => value.value === 'sm')?.slots).toEqual([
      { slot: 'content', defaults: expect.stringContaining('24rem') }
    ])
  })

  test('a theme without slots offers `base`, and its variants style it whole', () => {
    const fields = componentFields('input')
    expect(fields.slotted).toBe(false)
    expect(fields.slots).toEqual([{ slot: 'base', defaults: expect.stringContaining('w-full') }])
    const size = fields.variants.find((variant) => variant.name === 'size')
    expect(size?.values.find((value) => value.value === 'xs')?.slots[0]?.slot).toBe('base')
  })

  test('editing writes the theme file shape and clearing a field removes what it set', () => {
    let components = setSlotClasses({}, 'button', 'base', ' font-bold ')
    components = setVariantClasses(components, 'button', 'size', 'sm', 'base', 'h-8', true)
    components = setVariantClasses(components, 'input', 'size', 'xs', 'base', 'h-5', false)
    components = setThemedDefault(components, 'button', 'shape', 'pill')
    expect(components).toEqual({
      button: {
        slots: { base: 'font-bold' },
        variants: { size: { sm: { base: 'h-8' } } },
        defaultVariants: { shape: 'pill' }
      },
      input: { variants: { size: { xs: 'h-5' } } }
    })
    expect(slotClasses(components, 'button', 'base')).toBe('font-bold')
    expect(variantClasses(components, 'button', 'size', 'sm', 'base')).toBe('h-8')
    expect(variantClasses(components, 'input', 'size', 'xs', 'base')).toBe('h-5')
    expect(themedDefault(components, 'button', 'shape')).toBe('pill')

    components = setSlotClasses(components, 'button', 'base', '')
    components = setVariantClasses(components, 'button', 'size', 'sm', 'base', '', true)
    components = setThemedDefault(components, 'button', 'shape', undefined)
    components = setVariantClasses(components, 'input', 'size', 'xs', 'base', '', false)
    expect(components).toEqual({})
  })

  test('a boolean variant keeps its default as a boolean', () => {
    const components = setThemedDefault({}, 'iconButton', 'active', 'true')
    expect(components).toEqual({ iconButton: { defaultVariants: { active: true } } })
    expect(themedDefault(components, 'iconButton', 'active')).toBe('true')
  })
  test('edits a theme the editor holds as reactive state, as Settings hands it over', () => {
    const components = reactive({ button: { defaultVariants: { shape: 'pill' as const } } })
    expect(setSlotClasses(components, 'button', 'icon', 'size-5')).toEqual({
      button: { defaultVariants: { shape: 'pill' }, slots: { icon: 'size-5' } }
    })
  })
})
