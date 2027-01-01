<script setup lang="ts">
import { AlertDialogAction, AlertDialogCancel } from 'reka-ui'
import { computed, ref, useTemplateRef, watch } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import { mcpConnectionSettings } from '@/app/integrations/mcp'
import { useMCPConnectionForm } from '@/app/integrations/mcp/settings/form'
import { useMCPConnectionTest } from '@/app/integrations/mcp/settings/probe'
import { useMCPConnectionSignIn } from '@/app/integrations/mcp/settings/sign-in'
import { useMCPConnectionSettings } from '@/app/integrations/mcp/settings/use'
import { useSettingsFormGuard } from '@/app/settings/navigation/use'
import SettingsLink from '@/components/settings/layout/SettingsLink.vue'
import SettingsPage from '@/components/settings/layout/SettingsPage.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import { AppAlertDialogRoot, AppDialogFooter, AppDialogHeader } from '@/components/ui/dialog'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import AppActionRow from '@/components/ui/list/AppActionRow.vue'
import PanelDrillIn from '@/components/ui/panel/PanelDrillIn.vue'
import { MCP_CONNECTIONS_DOCS_URL } from '@/constants'

import MCPConnectionEditor from './MCPConnectionEditor.vue'

const automation = useMessages('automation')
const common = useMessages('common')
const editing = ref(false)
const tokenDraft = ref('')
const deleteOpen = ref(false)

const settings = useMessages('settings')
const editorElement = useTemplateRef('editorElement')
const form = useMCPConnectionForm(settings, automation)
const { draft, errors: fieldErrors } = form
const signIn = useMCPConnectionSignIn(draft)
const connection = useMCPConnectionSettings(draft, tokenDraft, automation, undefined, signIn)
const { tokenStatus, error, saveResult, clearCredential } = connection
const connectionTest = useMCPConnectionTest({
  draft,
  token: tokenDraft,
  tokenStatus,
  credentialCleared: connection.credentialCleared,
  grant: signIn.grant,
  grantURL: connection.grantURL,
  saved: connection.savedConnection
})
/** Whether the editor's connection has the sign-in its URL needs, made now or saved for that URL. */
const signedIn = computed(
  () => signIn.grant.value?.tokens !== undefined || connection.signedInAt(draft.value.url)
)
watch(
  () =>
    draft.value.authenticationType === 'oauth'
      ? signedIn.value
      : Boolean(tokenDraft.value.trim() || tokenStatus.value === 'configured'),
  form.setCredentialReady,
  { immediate: true, flush: 'sync' }
)
const dirty = computed(
  () =>
    form.dirty.value ||
    tokenDraft.value.length > 0 ||
    connection.credentialCleared.value ||
    signIn.grant.value !== null
)
const busy = computed(() => connection.busy.value || form.isSubmitting.value)
const refreshing = computed(
  () => connectionTest.testing.value && draft.value.authenticationType === 'oauth'
)
useSettingsFormGuard(
  {
    dirty,
    busy,
    cancel,
    crumb: {
      parent: () => automation.value.connections,
      title: () =>
        draft.value.id ? automation.value.editConnection : automation.value.addServerConnection
    }
  },
  editing
)
function startAdd() {
  connection.startAdd()
  editing.value = true
}
async function startEdit(id: string) {
  if (await connection.startEdit(id)) editing.value = true
}
function cancel() {
  editing.value = false
  connectionTest.reset()
}
/**
 * The draft and token are cleared once the editor has slid away, so it never shows them emptying;
 * an editor opened again meanwhile has set its own.
 */
function closed() {
  if (!editing.value) connection.cancel()
}
const submit = form.handleSubmit(async () => {
  if ((await connection.save()) === 'saved') cancel()
})
async function save() {
  // A test may refresh the sign-in, which Save must not write as it was before.
  if (busy.value || refreshing.value) return
  await submit()
  await editorElement.value?.focusInvalid()
}
async function testConnection() {
  if (busy.value) return
  const { valid } = await form.blur('url')
  // Cancel may close the editor while the URL is checked; a closed editor sends nothing.
  if (!editing.value) return
  if (!valid) {
    await editorElement.value?.focusInvalid()
    return
  }
  await connectionTest.test()
}
async function remove() {
  if (await connection.remove()) cancel()
  deleteOpen.value = false
}
</script>

<template>
  <PanelDrillIn :open="editing" @closed="closed">
    <template #detail>
      <MCPConnectionEditor
        ref="editorElement"
        v-model:draft="draft"
        v-model:token="tokenDraft"
        :token-status="tokenStatus"
        :signed-in="signedIn"
        :sign-in-status="signIn.status.value"
        :error="error"
        :save-result="saveResult"
        :field-errors="fieldErrors"
        :busy="busy"
        :testing="connectionTest.testing.value"
        :test-result="connectionTest.result.value"
        :test-error="connectionTest.error.value"
        @cancel="cancel"
        @save="save"
        @test="testConnection"
        @blur-field="form.blur"
        @remove="deleteOpen = true"
        @clear="clearCredential"
        @sign-in="signIn.signIn"
        @reopen-sign-in="signIn.reopen"
        @cancel-sign-in="signIn.cancel"
      />
    </template>
    <SettingsPage>
      <div class="flex flex-col gap-6">
        <slot />
        <SettingsSection :aria-busy="busy" data-mcp-connections>
          <template #title>{{ automation.connections }}</template>
          <template #description>
            {{ automation.connectionsDescription }}
            <SettingsLink :href="MCP_CONNECTIONS_DOCS_URL">{{ common.learnMore }}</SettingsLink>
          </template>
          <template #actions>
            <AppButton variant="outline" :loading="busy" @click="startAdd">
              <template #leading><icon-lucide-plus class="size-3.5" /></template>
              {{ automation.addConnection }}
            </AppButton>
          </template>
          <div v-if="mcpConnectionSettings.connections.length" class="flex flex-col gap-1.5">
            <AppActionRow
              v-for="item in mcpConnectionSettings.connections"
              :key="item.id"
              :disabled="busy"
              @click="startEdit(item.id)"
            >
              <template #leading><icon-lucide-plug class="size-3.5" /></template>
              {{ item.name }}
              <template #description>{{ item.transport.url }}</template>
              <template #trailing>
                <span class="text-xs">{{ item.enabled ? common.enabled : common.disabled }}</span>
                <icon-lucide-chevron-right data-direction="reading" class="size-3.5" />
              </template>
            </AppActionRow>
          </div>
          <AppPlaceholder v-else size="compact" :fill="false" :label="automation.noConnections" />
        </SettingsSection>
      </div>
    </SettingsPage>
  </PanelDrillIn>
  <AppAlertDialogRoot v-model:open="deleteOpen">
    <AppDialogHeader
      :heading="automation.deleteConnection"
      :description="automation.deleteConnectionDescription"
      :show-close="false"
    />
    <AppDialogFooter>
      <AlertDialogCancel as-child>
        <AppButton>{{ common.cancel }}</AppButton>
      </AlertDialogCancel>
      <AlertDialogAction as-child>
        <AppButton color="error" variant="solid" :loading="busy" @click="remove">
          {{ automation.deleteConnection }}
        </AppButton>
      </AlertDialogAction>
    </AppDialogFooter>
  </AppAlertDialogRoot>
</template>
