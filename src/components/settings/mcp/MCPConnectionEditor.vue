<script setup lang="ts">
import { computed, useTemplateRef } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import type { MCPConnectionDraft } from '@/app/integrations/mcp'
import type {
  MCPConnectionTestFailure,
  MCPConnectionTestResult
} from '@/app/integrations/mcp/probe'
import type { MCPConnectionFieldErrors } from '@/app/integrations/mcp/settings/form'
import type { MCPSignInStatus } from '@/app/integrations/mcp/settings/sign-in'
import type { CredentialStatus } from '@/app/settings/credentials/types'
import type { SettingsSaveResult } from '@/app/settings/save-result'
import { focusInvalidField } from '@/components/settings/layout/focus'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsPage from '@/components/settings/layout/SettingsPage.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSaveFeedback from '@/components/settings/layout/SettingsSaveFeedback.vue'
import ProviderConnectionTestButton from '@/components/settings/provider/ProviderConnectionTestButton.vue'
import ProviderSettingsField from '@/components/settings/provider/ProviderSettingsField.vue'
import ProviderSettingsInput from '@/components/settings/provider/ProviderSettingsInput.vue'
import ProviderSettingsKeyField from '@/components/settings/provider/ProviderSettingsKeyField.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'
import { settingsSelectUI } from '@/theme/settings/controls'

const draft = defineModel<MCPConnectionDraft>('draft', { required: true })
const token = defineModel<string>('token', { required: true })
const {
  tokenStatus,
  signedIn = false,
  signInStatus = 'idle',
  busy,
  error,
  saveResult,
  fieldErrors = {},
  testing = false,
  testResult = null,
  testError = ''
} = defineProps<{
  tokenStatus: CredentialStatus
  /** Whether an OAuth connection has a sign-in for its URL, made now or saved. */
  signedIn?: boolean
  signInStatus?: MCPSignInStatus
  busy: boolean
  error: string
  saveResult?: SettingsSaveResult | null
  fieldErrors?: MCPConnectionFieldErrors
  testing?: boolean
  testResult?: MCPConnectionTestResult | null
  testError?: string
}>()
defineEmits<{
  cancel: []
  save: []
  test: []
  remove: []
  clear: []
  blurField: [field: 'name' | 'url' | 'credential']
  signIn: []
  reopenSignIn: []
  cancelSignIn: []
}>()
const automation = useMessages('automation')
const common = useMessages('common')
const credentials = useMessages('credentials')
const settings = useMessages('settings')
const authenticationOptions = computed(() => [
  { value: 'none' as const, label: automation.value.authenticationNone },
  { value: 'bearer' as const, label: automation.value.bearerToken },
  { value: 'oauth' as const, label: automation.value.authenticationOAuth }
])
const signingIn = computed(() => signInStatus === 'waiting')
const signInError = computed(() => {
  switch (signInStatus) {
    case 'blocked':
      return automation.value.signInBlocked
    case 'expired':
      return automation.value.signInExpired
    case 'failed':
      return automation.value.signInFailed
    default:
      return undefined
  }
})
const testStatus = computed(() => {
  if (testing) return 'testing'
  if (testError) return 'error'
  if (!testResult) return 'idle'
  return testResult.ok ? 'success' : 'error'
})
const testFailureMessages = computed<Record<MCPConnectionTestFailure, string>>(() => ({
  'missing-token': automation.value.connectionTestMissingToken,
  'sign-in': automation.value.connectionTestSignIn,
  auth: automation.value.connectionTestAuthFailed,
  'not-found': automation.value.connectionTestNotFound,
  'server-error': automation.value.connectionTestServerError,
  'not-mcp': automation.value.connectionTestNotMCP,
  'browser-network': automation.value.connectionTestBrowserNetwork,
  network: automation.value.connectionTestNetwork,
  timeout: automation.value.connectionTestTimeout
}))
const testMessage = computed(() => {
  if (testError) return testError
  if (!testResult) return undefined
  return testResult.ok
    ? automation.value.connectionTestSuccess({ count: testResult.tools })
    : testFailureMessages.value[testResult.reason]
})
const formElement = useTemplateRef<HTMLFormElement>('formElement')
defineExpose({ focusInvalid: () => focusInvalidField(formElement.value) })
</script>

<template>
  <form
    ref="formElement"
    class="flex min-h-0 min-w-0 flex-1 flex-col"
    :aria-busy="busy"
    novalidate
    @submit.prevent="$emit('save')"
  >
    <SettingsPage>
      <div class="flex flex-col gap-3">
        <fieldset :disabled="busy || signingIn" class="flex min-w-0 flex-col gap-3">
          <ProviderSettingsField
            v-slot="{ control }"
            :label="automation.connectionName"
            :hint="automation.connectionNameHint"
            :error="fieldErrors.name"
            @blur="$emit('blurField', 'name')"
          >
            <ProviderSettingsInput
              v-bind="control"
              v-model="draft.name"
              :aria-label="automation.connectionName"
              autocomplete="off"
            />
          </ProviderSettingsField>
          <ProviderSettingsField
            v-slot="{ control }"
            :label="automation.serverURL"
            :hint="automation.serverURLHint"
            :error="fieldErrors.url"
            @blur="$emit('blurField', 'url')"
          >
            <ProviderSettingsInput
              v-bind="control"
              v-model="draft.url"
              type="url"
              :aria-label="automation.serverURL"
              placeholder="https://example.com/mcp"
              autocomplete="off"
              autocapitalize="off"
              :spellcheck="false"
            />
          </ProviderSettingsField>
          <SettingsGroup>
            <SettingsRow :label="automation.enableConnection">
              <AppSwitch
                v-model="draft.enabled"
                :label="automation.enableConnection"
                :disabled="busy"
              />
            </SettingsRow>
            <SettingsRow :label="automation.connectionAuthentication">
              <AppSelect
                v-model="draft.authenticationType"
                :label="automation.connectionAuthentication"
                :options="authenticationOptions"
                :ui="settingsSelectUI"
                :disabled="busy"
              />
            </SettingsRow>
          </SettingsGroup>
          <ProviderSettingsKeyField
            v-if="draft.authenticationType === 'bearer'"
            v-model="token"
            :label="automation.bearerToken"
            input-id="mcp-bearer-token"
            :saved="tokenStatus === 'configured'"
            kind="api"
            :placeholder="
              tokenStatus === 'configured'
                ? credentials.savedReplace
                : automation.bearerTokenPlaceholder
            "
            :hint="
              tokenStatus === 'configured'
                ? settings.savedCredentialHint
                : automation.bearerTokenRequired
            "
            :error="fieldErrors.credential"
            @clear="$emit('clear')"
            @blur="$emit('blurField', 'credential')"
          />
        </fieldset>
        <SettingsGroup v-if="draft.authenticationType === 'oauth'">
          <SettingsRow
            :label="automation.signInAccount"
            :description="
              signingIn
                ? automation.signInWaiting
                : signedIn
                  ? automation.signInDone
                  : automation.signInHint
            "
          >
            <div class="flex items-center gap-2">
              <template v-if="signingIn">
                <AppButton variant="link" @click="$emit('reopenSignIn')">{{
                  automation.signInReopen
                }}</AppButton>
                <AppButton @click="$emit('cancelSignIn')">{{ common.cancel }}</AppButton>
              </template>
              <AppButton
                v-else
                variant="outline"
                :disabled="busy || !draft.url.trim()"
                @click="$emit('signIn')"
                >{{ signedIn ? automation.signInAgain : automation.signIn }}</AppButton
              >
            </div>
          </SettingsRow>
        </SettingsGroup>
        <p v-if="signInError" role="alert" class="text-xs text-error">{{ signInError }}</p>
        <p
          v-if="draft.authenticationType === 'oauth' && fieldErrors.credential"
          role="alert"
          class="text-xs text-error"
        >
          {{ fieldErrors.credential }}
        </p>
        <ProviderConnectionTestButton
          :status="testStatus"
          :message="testMessage"
          :disabled="busy || signingIn"
          @test="$emit('test')"
        />
        <SettingsSaveFeedback :error="error" :result="saveResult" />
      </div>
      <template v-if="draft.id" #footer-start>
        <AppButton color="error" variant="link" :disabled="busy" @click="$emit('remove')">{{
          automation.deleteConnection
        }}</AppButton>
      </template>
      <template #footer>
        <AppButton :disabled="busy" @click="$emit('cancel')">{{ common.cancel }}</AppButton>
        <AppButton
          type="submit"
          color="primary"
          variant="solid"
          :loading="busy"
          :disabled="signingIn || (testing && draft.authenticationType === 'oauth')"
          >{{ common.save }}</AppButton
        >
      </template>
    </SettingsPage>
  </form>
</template>
