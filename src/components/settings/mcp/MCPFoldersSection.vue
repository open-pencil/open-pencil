<script setup lang="ts">
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import { mcpDirectories } from '@/app/automation/mcp/preferences'
import { mcpFolderRows } from '@/app/automation/mcp/settings/tree'
import { useMCPSettings } from '@/app/automation/mcp/settings/use'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'

/** The folders the desktop app gives its MCP server, with whether each asks about every file. */
const automation = useMessages('automation')
const { addDirectory, removeDirectory, setTrusted } = useMCPSettings()
const rows = computed(() => mcpFolderRows(mcpDirectories.value ?? []))
// Literal classes, so Tailwind finds them; deeper folders keep the last indent. The switches stay
// in one column, and only the names step in.
const INDENT = ['', '', 'ps-4', 'ps-8']
</script>

<template>
  <SettingsSection data-mcp-folders>
    <template #title>{{ automation.fileFolders }}</template>
    <template #description>{{ automation.fileFoldersHint }}</template>
    <template #actions>
      <AppButton variant="outline" @click="addDirectory">
        <template #leading><icon-lucide-plus class="size-3.5" /></template>
        {{ automation.addFolder }}
      </AppButton>
    </template>
    <!-- A folder inside another listed folder is indented under it: its switch decides for the
         files inside it. -->
    <ul v-if="rows.length" class="overflow-clip rounded border border-border text-xs">
      <li
        v-for="row in rows"
        :key="row.path"
        class="flex min-h-8 items-center gap-3 border-border py-1 ps-3 pe-1 transition-colors not-first:border-t hover:bg-hover"
      >
        <Tip :label="automation.allowUnattended">
          <AppSwitch
            :model-value="row.trusted"
            :label="automation.dontAskIn({ folder: row.name })"
            @update:model-value="setTrusted(row.path, $event)"
          />
        </Tip>
        <span
          :class="['flex min-w-0 flex-1 items-center gap-1.5', INDENT[row.depth] ?? INDENT.at(-1)]"
        >
          <icon-lucide-corner-down-right
            v-if="row.depth"
            data-direction="reading"
            class="size-3 shrink-0 text-muted"
            aria-hidden="true"
          />
          <Tip :label="row.path" truncated>
            <code class="min-w-0 flex-1 truncate text-2xs text-surface">{{ row.name }}</code>
          </Tip>
        </span>
        <IconButton
          :label="automation.removeFolder({ folder: row.name })"
          @click="removeDirectory(row.path)"
        >
          <icon-lucide-x class="size-3.5" />
        </IconButton>
      </li>
    </ul>
    <AppPlaceholder
      v-else
      size="compact"
      :fill="false"
      :label="mcpDirectories === null ? automation.homeFolderDefault : automation.noFileFolders"
    />
  </SettingsSection>
</template>
