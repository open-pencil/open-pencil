import type * as VueModule from 'vue'

import type * as IconButtonModule from '@/components/ui/button/IconButton.vue'
import type * as AppSelectModule from '@/components/ui/select/AppSelect.vue'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { pageModule } from '#tests/helpers/runner/browser/handle'

for (const custom of [false, true]) {
  test(`Select ${custom ? 'custom icon' : 'default value'} trigger preserves keyboard selection`, async ({
    page
  }) => {
    await page.goto('/?test')
    await new CanvasHelper(page).waitForInit()
    const vueModule = await pageModule<typeof VueModule>(page, 'vue')
    const appSelectModule = await pageModule<typeof AppSelectModule>(
      page,
      '/src/components/ui/select/AppSelect.vue'
    )
    const iconButtonModule = await pageModule<typeof IconButtonModule>(
      page,
      '/src/components/ui/button/IconButton.vue'
    )
    const fixture = await vueModule.evaluateHandle(
      async (
        { createApp, h, ref },
        {
          custom,
          appSelectModule: { default: AppSelect },
          iconButtonModule: { default: IconButton }
        }
      ) => {
        const value = ref('first')
        const disabled = ref(false)
        const host = document.createElement('div')
        host.dataset.slot = 'select-contract-fixture'
        document.body.append(host)
        const app = createApp(() =>
          h(
            AppSelect,
            {
              modelValue: value.value,
              disabled: disabled.value,
              'data-command': 'choose-test-style',
              'onUpdate:modelValue': (next: string) => {
                value.value = next
              },
              label: 'Choose style',
              options: [
                { value: 'first', label: 'First' },
                { value: 'second', label: 'Second' }
              ]
            },
            custom ? { trigger: () => h(IconButton, { label: 'Choose style' }) } : undefined
          )
        )
        app.mount(host)
        return {
          value: () => value.value,
          disable: () => {
            disabled.value = true
          },
          dispose() {
            app.unmount()
            host.remove()
          }
        }
      },
      { custom: custom, appSelectModule, iconButtonModule }
    )
    try {
      const host = page.locator('[data-slot="select-contract-fixture"]')
      const trigger = host.getByRole('combobox', { name: 'Choose style' })
      await expect(trigger).toHaveCount(1)
      await expect(host.locator('button button')).toHaveCount(0)
      await trigger.focus()
      await trigger.press('Enter')
      await expect(page.getByRole('option', { name: 'Second', exact: true })).toBeVisible()
      await page.getByRole('option', { name: 'Second', exact: true }).focus()
      await page.keyboard.press('Enter')
      await expect.poll(() => fixture.evaluate((state) => state.value())).toBe('second')
      await expect(trigger).toBeFocused()
      await trigger.press('Enter')
      await page.keyboard.press('Escape')
      await expect(trigger).toBeFocused()
      if (!custom) await expect(trigger).toHaveText('Second')
      await expect(trigger).toHaveAttribute('data-command', 'choose-test-style')
      await fixture.evaluate((state) => state.disable())
      await expect(trigger).toBeDisabled()
      await trigger.dispatchEvent('click')
      await expect(page.getByRole('option')).toHaveCount(0)
    } finally {
      await fixture.evaluate((state) => state.dispose())
      await fixture.dispose()
    }
  })
}
