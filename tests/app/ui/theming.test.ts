import { describe, expect, test } from 'bun:test'

import { createSSRApp, defineComponent, h, type VNode } from 'vue'
import { renderToString } from 'vue/server-renderer'

import { useButtonUI } from '@/components/ui/button/button'
import { useDialogUI } from '@/components/ui/dialog/ui'
import { useInputUI } from '@/components/ui/input/input'
import { useMenuUI } from '@/components/ui/menu/menu'
import type { ThemeOverrides } from '@/components/ui/theming/components'
import { provideComponentTheme } from '@/components/ui/theming/context'

/** What `read` returns in the setup of a component inside `themes`, the outermost first. */
async function inThemes<T>(themes: ThemeOverrides[], read: () => T): Promise<T> {
  const results: T[] = []
  const Probe = defineComponent(() => {
    results.push(read())
    return () => null
  })
  const tree = themes.reduceRight<() => VNode>(
    (child, overrides) => {
      const Theme = defineComponent(() => {
        provideComponentTheme(() => overrides)
        return child
      })
      return () => h(Theme)
    },
    () => h(Probe)
  )
  await renderToString(createSSRApp({ render: tree }))
  if (results.length !== 1) throw new Error('The probe did not render once')
  return results[0]
}

const classes = (value: string) => value.split(' ')

describe('component themes', () => {
  test('a component without a theme around it keeps its own styles', async () => {
    const base = await inThemes([], () => useButtonUI().styles.value.base)
    expect(classes(base)).toEqual(expect.arrayContaining(['rounded-md', 'h-7', 'font-medium']))
  })

  test('a theme replaces the classes it conflicts with and leaves the rest', async () => {
    const theme: ThemeOverrides = { button: { slots: { base: 'font-bold' } } }
    const base = await inThemes([theme], () => useButtonUI().styles.value.base)
    expect(classes(base)).toEqual(expect.arrayContaining(['rounded-md', 'font-bold']))
    expect(classes(base)).not.toContain('font-medium')
  })

  test('a themed default applies only where the instance does not choose', async () => {
    const theme: ThemeOverrides = { button: { defaultVariants: { shape: 'pill' } } }
    const { unset, chosen } = await inThemes([theme], () => ({
      unset: useButtonUI({ variants: () => ({ shape: undefined }) }).styles.value.base,
      chosen: useButtonUI({ variants: () => ({ shape: 'square' }) }).styles.value.base
    }))
    expect(classes(unset)).toContain('rounded-full')
    expect(classes(chosen)).toContain('rounded')
    expect(classes(chosen)).not.toContain('rounded-full')
  })

  test('a themed default is readable in script', async () => {
    const theme: ThemeOverrides = { input: { defaultVariants: { size: 'lg' } } }
    const read = () => useInputUI({ variants: () => ({ size: undefined }) }).variants.value
    expect(await inThemes([], read)).toMatchObject({ size: 'sm', density: 'compact' })
    expect(await inThemes([theme], read)).toMatchObject({ size: 'lg', density: 'compact' })
  })

  test('a component of one part keeps its own classes under a themed base', async () => {
    const theme: ThemeOverrides = {
      input: { slots: { base: 'italic' }, variants: { tone: { default: 'rounded-full' } } }
    }
    const { base } = await inThemes([theme], () => useInputUI().styles.value)
    expect(classes(base)).toEqual(
      expect.arrayContaining(['w-full', 'tabular-nums', 'italic', 'rounded-full'])
    )
    expect(classes(base)).not.toContain('rounded-md')
  })

  test('the instance wins over the nearest theme, and that over one further out', async () => {
    const outer: ThemeOverrides = {
      button: { slots: { base: 'font-bold', icon: 'size-5' }, defaultVariants: { size: 'lg' } }
    }
    const inner: ThemeOverrides = {
      button: { slots: { base: 'font-normal' }, defaultVariants: { size: 'xs' } }
    }
    const { themed, instance } = await inThemes([outer, inner], () => ({
      themed: useButtonUI().styles.value,
      instance: useButtonUI({ ui: () => ({ base: 'font-semibold' }) }).styles.value
    }))
    expect(classes(themed.base)).toEqual(expect.arrayContaining(['font-normal', 'h-6']))
    expect(classes(themed.base)).not.toContain('font-bold')
    expect(classes(instance.base)).toContain('font-semibold')
    expect(classes(instance.base)).not.toContain('font-normal')
  })

  test("a family's parts read the theme through plain properties", async () => {
    const theme: ThemeOverrides = {
      menu: { slots: { item: 'rounded-lg' }, defaultVariants: { justify: 'start' } }
    }
    const { item, custom } = await inThemes([theme], () => ({
      item: useMenuUI().item,
      custom: useMenuUI(() => ({ item: 'rounded-none' })).item
    }))
    expect(classes(item)).toEqual(expect.arrayContaining(['rounded-lg', 'justify-start']))
    expect(classes(item)).not.toContain('justify-between')
    expect(classes(custom)).toContain('rounded-none')
    expect(classes(custom)).not.toContain('rounded-lg')
  })

  test('an alert dialog is small unless a theme around it sizes dialogs', async () => {
    const alertContent = () =>
      useDialogUI(undefined, () => ({ size: undefined }), { size: 'sm' }).content
    expect(await inThemes([], alertContent)).toContain('w-[min(24rem,92vw)]')
    const theme: ThemeOverrides = { dialog: { defaultVariants: { size: 'lg' } } }
    expect(await inThemes([theme], alertContent)).toContain('w-[min(46rem,94vw)]')
    // A theme that sets dialogs to their own default still sizes alerts with them.
    const regular: ThemeOverrides = { dialog: { defaultVariants: { size: 'md' } } }
    expect(await inThemes([regular], alertContent)).toContain('w-[min(32rem,94vw)]')
    const chosen = () => useDialogUI(undefined, () => ({ size: 'md' }), { size: 'sm' }).content
    expect(await inThemes([theme], chosen)).toContain('w-[min(32rem,94vw)]')
  })

  test('a dialog footer keeps its actions at the end whatever a theme says', async () => {
    const theme: ThemeOverrides = { dialog: { slots: { footer: 'justify-start px-6' } } }
    const { footer } = await inThemes([theme], () => ({ ...useDialogUI() }))
    expect(classes(footer)).toEqual(expect.arrayContaining(['justify-end', 'px-6']))
    expect(classes(footer)).not.toContain('justify-start')
  })
})
