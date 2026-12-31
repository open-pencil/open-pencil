<script setup lang="ts">
import { ref, watch } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import {
  codeComponentsDevServer,
  DEFAULT_CODE_COMPONENTS_DEV_SERVER
} from '@/app/code/components/dev-server'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import AppInput from '@/components/ui/input/AppInput.vue'

/** The package a project adds to its Vite config, named as code in the description. */
const PLUGIN = '@open-pencil/code-components'

const settings = useMessages('settings')
const defaultDevServer = DEFAULT_CODE_COMPONENTS_DEV_SERVER
const draft = ref(codeComponentsDevServer.value)

// The field shows the address in use: one typed that is no address goes back to it.
function save() {
  codeComponentsDevServer.value = draft.value.trim()
  draft.value = codeComponentsDevServer.value
}
watch(codeComponentsDevServer, (devServer) => (draft.value = devServer))
</script>

<template>
  <SettingsSection>
    <template #title>{{ settings.codeComponents }}</template>
    <template #description>{{ settings.codeComponentsDescription({ plugin: PLUGIN }) }}</template>

    <SettingsGroup>
      <SettingsRow
        as="label"
        :label="settings.codeComponentsDevServer"
        :modified="codeComponentsDevServer !== defaultDevServer"
        @reset="codeComponentsDevServer = defaultDevServer"
      >
        <AppInput
          v-model="draft"
          type="url"
          data-test-id="settings-code-components-dev-server"
          class="w-full sm:w-64"
          :aria-label="settings.codeComponentsDevServer"
          :placeholder="defaultDevServer"
          @change="save"
          @enter="save"
        />
      </SettingsRow>
    </SettingsGroup>
  </SettingsSection>
</template>
