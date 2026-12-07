import { useEventListener } from '@vueuse/core'

import { IS_BROWSER } from '@open-pencil/core/constants'

import { overrideDocumentChatTransports, settleDocumentChats } from '@/app/ai/chat/document'
import { propertiesTab } from '@/app/ai/chat/panel'
import {
  apiKeyStatus,
  browserCredentialsRemembered,
  customAPIType,
  customBaseURL,
  customModelID,
  isConfigured,
  maxOutputTokens,
  modelID,
  providerDef,
  providerID,
  resolveAPIKey,
  setAPIKey
} from '@/app/ai/chat/storage'
import { exposeChatTransportOverride } from '@/app/browser-bridge'
import {
  pexelsKeyStatus,
  unsplashKeyStatus,
  setPexelsKey,
  setUnsplashKey,
  setRememberCredentials
} from '@/app/settings/credentials/media'
import { onBeforeReload } from '@/app/shell/reload'

// Stop the reply and save the conversation before the page goes. An announced reload waits for
// it; `pagehide` cannot, so other reloads save what they can.
onBeforeReload(({ asks }) =>
  // When leaving asks first, the conversation is saved before the question and the chat keeps
  // running for a user who stays; leaving stops the reply from `pagehide`.
  settleDocumentChats(!asks)
)
if (IS_BROWSER) {
  useEventListener(window, 'pagehide', (event) => {
    // A page kept for back navigation comes back with its chat.
    if (!event.persisted) void settleDocumentChats(true)
  })
}

if (IS_BROWSER) {
  exposeChatTransportOverride(overrideDocumentChatTransports)
}

export function useAIChat() {
  return {
    providerID,
    providerDef,
    apiKeyStatus,
    browserCredentialsRemembered,
    setAPIKey,
    resolveAPIKey,
    modelID,
    customBaseURL,
    customModelID,
    customAPIType,
    maxOutputTokens,
    pexelsKeyStatus,
    setPexelsKey,
    setRememberCredentials,
    unsplashKeyStatus,
    setUnsplashKey,
    activeTab: propertiesTab,
    isConfigured
  }
}
