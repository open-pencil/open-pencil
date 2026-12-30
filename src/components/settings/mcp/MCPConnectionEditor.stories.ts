import { ref } from 'vue'

import type { MCPConnectionDraft } from '@/app/integrations/mcp'
import type { MCPSignInStatus } from '@/app/integrations/mcp/settings/sign-in'
import type { CredentialStatus } from '@/app/settings/credentials/types'

import preview from '#storybook/preview'

import MCPConnectionEditor from './MCPConnectionEditor.vue'

type Args = {
  draft: MCPConnectionDraft
  tokenStatus: CredentialStatus
  signedIn: boolean
  signInStatus: MCPSignInStatus
  busy: boolean
  error: string
}
const emptyDraft: MCPConnectionDraft = {
  id: null,
  name: '',
  url: '',
  enabled: false,
  authenticationType: 'none'
}
const savedDraft: MCPConnectionDraft = {
  id: 'mcp-story',
  name: 'Design library',
  url: 'https://example.com/mcp',
  enabled: true,
  authenticationType: 'bearer'
}
const oauthDraft: MCPConnectionDraft = { ...savedDraft, authenticationType: 'oauth' }
const meta = preview.type<{ args: Args }>().meta({
  title: 'App/Settings/MCP/Connection Editor',
  args: {
    draft: emptyDraft,
    tokenStatus: 'missing',
    signedIn: false,
    signInStatus: 'idle',
    busy: false,
    error: ''
  },
  render: (args) => ({
    components: { MCPConnectionEditor },
    setup: () => ({ args, draft: ref({ ...args.draft }), token: ref('') }),
    template:
      '<div class="max-w-lg bg-panel p-4"><MCPConnectionEditor v-model:draft="draft" v-model:token="token" :token-status="args.tokenStatus" :signed-in="args.signedIn" :sign-in-status="args.signInStatus" :busy="args.busy" :error="args.error" /></div>'
  })
})
export const Create = meta.story()
export const Edit = meta.story({ args: { draft: savedDraft, tokenStatus: 'configured' } })
export const MissingCredential = meta.story({ args: { draft: savedDraft } })
export const Saving = meta.story({
  args: { draft: savedDraft, tokenStatus: 'configured', busy: true }
})
export const CredentialFailure = meta.story({
  args: { draft: savedDraft, error: 'The credential store is locked. Unlock it and try again.' }
})
export const OAuthSignedOut = meta.story({ args: { draft: oauthDraft } })
export const OAuthSigningIn = meta.story({ args: { draft: oauthDraft, signInStatus: 'waiting' } })
export const OAuthSignedIn = meta.story({ args: { draft: oauthDraft, signedIn: true } })
export const OAuthSignInFailed = meta.story({ args: { draft: oauthDraft, signInStatus: 'failed' } })
