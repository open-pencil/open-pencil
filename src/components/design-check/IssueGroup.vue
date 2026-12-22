<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuTrigger
} from 'reka-ui'
import { computed, ref } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppCollapsible from '@/components/ui/collapsible/AppCollapsible.vue'
import { useInlineSide } from '@/components/ui/direction/inline-side'
import SeverityIcon from '@/components/ui/feedback/SeverityIcon.vue'
import AppDropdownMenuRoot from '@/components/ui/menu/AppDropdownMenuRoot.vue'
import { useMenuUI } from '@/components/ui/menu/menu'
import MenuScrollArea from '@/components/ui/menu/MenuScrollArea.vue'
import Tip from '@/components/ui/overlay/Tip.vue'

import IssueRow from './IssueRow.vue'
import type { IssueGroupView, IssueRowView } from './types'
import { designCheck } from './ui'

const startSide = useInlineSide('start')
const { group } = defineProps<{ group: IssueGroupView }>()
const open = defineModel<boolean>('open', { default: true })
const emit = defineEmits<{
  openRow: [row: IssueRowView]
  hoverRow: [row: IssueRowView | null]
  fix: [row: IssueRowView]
  ignore: [row: IssueRowView]
  restore: [row: IssueRowView]
  fixAll: []
  turnOff: []
  showMore: []
}>()

const messages = useMessages('design-check')
const styles = designCheck()
const menuCls = useMenuUI({ content: 'min-w-40' })
const itemMenu = useMenuUI(undefined, { justify: 'start' })
const menuOpen = ref(false)

const hiddenCount = computed(() => group.count - group.rows.length)
</script>

<template>
  <AppCollapsible
    v-model:open="open"
    :data-rule-id="group.ruleId"
    :data-menu-open="menuOpen ? '' : undefined"
    :ui="{
      root: styles.group(),
      header: styles.groupHeader(),
      trigger: styles.groupTrigger(),
      icon: styles.chevron(),
      label: styles.groupLabel(),
      actions: styles.groupActions()
    }"
  >
    <template #label>
      <SeverityIcon :severity="group.severity" />
      <Tip :label="group.help ?? undefined" :side="startSide">
        <span :class="styles.groupTitle()">{{ group.title }}</span>
      </Tip>
      <span :class="styles.groupCount()">{{ group.count }}</span>
    </template>
    <template #actions>
      <AppButton v-if="group.fixes.length > 1" color="primary" size="xs" @click="emit('fixAll')">
        {{
          group.bindsOnly
            ? messages.bindAll({ count: group.fixes.length })
            : messages.fixAll({ count: group.fixes.length })
        }}
      </AppButton>
      <AppDropdownMenuRoot v-model:open="menuOpen" :modal="false">
        <DropdownMenuTrigger as-child>
          <IconButton size="xs" :label="messages.ruleActions">
            <icon-lucide-ellipsis class="size-3.5" />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuPortal>
          <DropdownMenuContent side="bottom" align="end" :side-offset="4" :class="menuCls.content">
            <MenuScrollArea>
              <DropdownMenuItem :class="itemMenu.item" @select="emit('turnOff')">
                <icon-lucide-eye-off class="size-3.5 text-muted" aria-hidden="true" />
                {{ messages.turnOffRule }}
              </DropdownMenuItem>
            </MenuScrollArea>
          </DropdownMenuContent>
        </DropdownMenuPortal>
      </AppDropdownMenuRoot>
    </template>

    <ul :class="styles.rows()">
      <IssueRow
        v-for="row in group.rows"
        :key="row.key"
        :row="row"
        @open="emit('openRow', row)"
        @hover="(hovered) => emit('hoverRow', hovered ? row : null)"
        @fix="emit('fix', row)"
        @ignore="emit('ignore', row)"
        @restore="emit('restore', row)"
      />
    </ul>
    <AppButton
      v-if="hiddenCount > 0"
      color="primary"
      size="xs"
      :class="styles.more()"
      @click="emit('showMore')"
    >
      {{ messages.showMore({ count: hiddenCount }) }}
    </AppButton>
  </AppCollapsible>
</template>
