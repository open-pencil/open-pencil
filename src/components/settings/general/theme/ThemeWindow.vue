<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed, ref } from 'vue'

import type { Fill } from '@open-pencil/scene-graph'
import { useMessages } from '@open-pencil/vue/i18n'

import { provideThemeComponents } from '@/app/shell/theme/components'
import { themeStyle, type ThemeDefinition } from '@/app/shell/theme/define'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import { useMenuUI } from '@/components/ui/menu/menu'
import { useTooltipUI } from '@/components/ui/overlay/tooltip'
import FillSwatchTrigger from '@/components/ui/paint/FillSwatchTrigger.vue'
import PanelHeader from '@/components/ui/panel/PanelHeader.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import theme from '@/theme/settings/theme/window'

/**
 * A theme at work in a small editor window drawn from the app's own controls, in the theme's colors,
 * corners, font, and component styles, whatever theme the page around it is in. It is a picture:
 * inert, so its controls take no focus and leave the page's own the only ones read out.
 */
const { definition } = defineProps<{ definition: ThemeDefinition }>()

provideThemeComponents(() => definition.components ?? {})

const panels = useMessages('panels')
const tools = useMessages('tools')
const menuMessages = useMessages('menu')
const commands = useMessages('commands')
const collaboration = useMessages('collaboration')
const settings = useMessages('settings')
const styles = tv(theme)()
const menu = useMenuUI()
const tooltip = useTooltipUI()
const style = computed(() => themeStyle(definition))
const width = ref('240')
const height = ref('160')
const fill: Fill = {
  type: 'SOLID',
  color: { r: 0.39, g: 0.4, b: 0.95, a: 1 },
  opacity: 1,
  visible: true
}
const HANDLES = [
  '-top-1 -inset-s-1',
  '-top-1 -inset-e-1',
  '-bottom-1 -inset-s-1',
  '-bottom-1 -inset-e-1'
]
</script>

<template>
  <div
    data-slot="theme-window"
    :data-theme="definition.appearance"
    inert
    aria-hidden="true"
    :style="style"
    :class="styles.root()"
  >
    <div :class="styles.toolbar()">
      <IconButton :label="tools.move" size="sm" active><icon-lucide-mouse-pointer-2 /></IconButton>
      <IconButton :label="tools.frame" size="sm" menu><icon-lucide-frame /></IconButton>
      <IconButton :label="tools.rectangle" size="sm"><icon-lucide-square /></IconButton>
      <IconButton :label="tools.pen" size="sm"><icon-lucide-pen-tool /></IconButton>
      <IconButton :label="tools.text" size="sm"><icon-lucide-type /></IconButton>
      <div :class="styles.toolbarEnd()">
        <AppButton color="primary" variant="solid" size="xs">{{ collaboration.share }}</AppButton>
      </div>
    </div>
    <div :class="styles.body()">
      <div :class="styles.layers()">
        <PanelHeader>{{ panels.layers }}</PanelHeader>
        <div :class="styles.rows()">
          <div :class="styles.selected()">
            <icon-lucide-frame :class="styles.icon()" />{{ settings.themeSpecimenFrame }}
          </div>
          <div :class="styles.child()">
            <icon-lucide-type :class="styles.icon()" />{{ settings.themeSpecimenTitle }}
          </div>
          <div :class="styles.row()">
            <icon-lucide-component :class="styles.componentIcon()" />{{
              settings.themeSpecimenButton
            }}
          </div>
        </div>
      </div>
      <div :class="styles.canvas()">
        <div :class="[tooltip.content, styles.tooltip()]">
          {{ tools.frame }}
        </div>
        <div :class="styles.frame()">
          <span :class="styles.frameName()">{{ settings.themeSpecimenFrame }}</span>
          <div :class="styles.selection()">
            <span v-for="place in HANDLES" :key="place" :class="[styles.handle(), place]" />
            <span :class="styles.size()">{{ width }} × {{ height }}</span>
          </div>
        </div>
        <div :class="[menu.content, styles.menu()]">
          <div :class="menu.item">{{ menuMessages.copy }}</div>
          <div :class="menu.item" data-highlighted>{{ menuMessages.paste }}</div>
          <div :class="menu.separator" />
          <div :class="menu.item">{{ commands.group }}</div>
          <div :class="menu.item">{{ commands.bringToFront }}</div>
        </div>
      </div>
      <div :class="styles.design()">
        <PanelHeader>{{ panels.design }}</PanelHeader>
        <PanelSection :label="panels.layout">
          <div :class="styles.fields()">
            <AppInput v-model="width" tone="panel" size="xs" :aria-label="panels.width">
              <template #leading>W</template>
            </AppInput>
            <AppInput v-model="height" tone="panel" size="xs" :aria-label="panels.height">
              <template #leading>H</template>
            </AppInput>
          </div>
        </PanelSection>
        <PanelSection :label="panels.fill">
          <div :class="styles.fill()">
            <FillSwatchTrigger :fill="fill" :label="panels.fill" />
            <AppInput model-value="6366F2" tone="panel" size="xs" :aria-label="panels.fill" />
          </div>
        </PanelSection>
      </div>
    </div>
  </div>
</template>
