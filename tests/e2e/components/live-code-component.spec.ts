import {
  withCodeComponent,
  withCodeSlot,
  type CodeComponent
} from '@open-pencil/scene-graph/code-components'

import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { island, startPreview } from '#tests/helpers/components/behaviours'

const editor = useEditorSetupWithClear('/?test&no-rulers')

/** A panel whose buttons hide its slot content and move it down. */
const PANEL: CodeComponent = {
  framework: 'vue',
  filename: 'Panel.vue',
  source: `<script setup>
import { ref } from 'vue'
const open = ref(true)
const room = ref(0)
</script>
<template>
  <div style="width: 300px; height: 200px">
    <button @click="open = !open">Toggle</button>
    <button @click="room += 50">Move</button>
    <div :style="{ height: room + 'px' }" />
    <slot v-if="open" />
  </div>
</template>`,
  props: {}
}

/** The panel on the page with a layer in its default slot. */
async function createPanel() {
  const pluginData = {
    instance: withCodeComponent({ pluginData: [] }, PANEL),
    content: withCodeSlot({ pluginData: [] }, 'default')
  }
  return editor.page.evaluate((data) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const instance = store.graph.createNode('COMPONENT_RENDER', store.state.currentPageId, {
      x: 100,
      y: 100,
      width: 300,
      height: 200,
      pluginData: data.instance
    })
    const content = store.graph.createNode('RECTANGLE', instance.id, {
      name: 'Content',
      width: 80,
      height: 40,
      fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, visible: true, opacity: 1 }],
      pluginData: data.content
    })
    store.requestRender()
    return { instanceId: instance.id, contentId: content.id }
  }, pluginData)
}

test('slot content follows the live component as it moves and hides it', async () => {
  const { instanceId } = await createPanel()
  await editor.canvas.waitForRender()
  await startPreview(editor.page)
  const panel = island(editor.page, instanceId)
  const content = panel.locator('[data-layer$="Content"]')
  const live = panel.frameLocator('iframe')
  await expect(content).toBeVisible()

  const top = async () => (await content.boundingBox())?.y ?? Number.NaN
  await live.getByRole('button', { name: 'Move' }).click()
  const stand = live.locator('[id^="op-slot-layer-"]')
  await expect
    .poll(async () => Math.abs((await top()) - ((await stand.boundingBox())?.y ?? 0)))
    .toBeLessThan(1)

  await live.getByRole('button', { name: 'Toggle' }).click()
  await expect(content).toBeHidden()
  await live.getByRole('button', { name: 'Toggle' }).click()
  await expect(content).toBeVisible()
  await editor.page.keyboard.press('Escape')
})

test('a drawing tool draws over a code component that plays in place', async () => {
  const { instanceId } = await createPanel()
  await editor.canvas.waitForRender()
  await editor.page.evaluate((id) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    store.playFrame(id)
  }, instanceId)
  const frame = island(editor.page, instanceId).locator('iframe')
  await expect(frame).toBeVisible()
  await expect(frame).toHaveCSS('pointer-events', 'auto')

  await editor.page.evaluate(() => window.openPencil?.getStore?.().setTool('RECTANGLE'))
  await expect(frame).toHaveCSS('pointer-events', 'none')
})
