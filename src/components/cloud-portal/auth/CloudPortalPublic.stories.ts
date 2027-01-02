import { expect, within } from 'storybook/test'
import { provide } from 'vue'
import IconCheck from '~icons/lucide/check'
import IconClock from '~icons/lucide/clock'
import IconMailCheck from '~icons/lucide/mail-check'
import IconMonitorX from '~icons/lucide/monitor-x'

import AppButton from '@/components/ui/button/AppButton.vue'

import preview from '#storybook/preview'

import { PORTAL_LEGAL } from '../layout/legal'
import PortalAppApproval from './PortalAppApproval.vue'
import PortalDeviceApproval from './PortalDeviceApproval.vue'
import PortalNotice from './PortalNotice.vue'
import PortalResetPassword from './PortalResetPassword.vue'
import PortalSignIn from './PortalSignIn.vue'
import PortalTerms from './PortalTerms.vue'
import PortalTwoFactor from './PortalTwoFactor.vue'

const host = 'cloud.studio.example'
const frame = (inner: string) => `<div class="h-180">${inner}</div>`
const components = {
  PortalAppApproval,
  PortalDeviceApproval,
  PortalNotice,
  PortalResetPassword,
  PortalSignIn,
  PortalTerms,
  PortalTwoFactor,
  AppButton,
  IconCheck,
  IconClock,
  IconMailCheck,
  IconMonitorX
}

const meta = preview.meta({
  title: 'App/Cloud/Portal/Public Pages',
  tags: ['autodocs'],
  parameters: { layout: 'fullscreen' }
})

const story = (template: string) => ({
  render: () => ({ components, setup: () => ({ host }), template: frame(template) })
})

/** A server with its own terms, privacy policy, abuse address, and minimum age, as `[legal]` sets. */
const legal = {
  termsURL: 'https://studio.example/terms',
  privacyURL: 'https://studio.example/privacy',
  termsVersion: '2026-11-15',
  requireAcceptance: true,
  abuseEmail: 'abuse@studio.example',
  minimumAge: 16
}
const legalStory = (template: string) => ({
  render: () => ({
    components,
    setup: () => {
      provide(PORTAL_LEGAL, legal)
      return { host, legal }
    },
    template: frame(template)
  })
})

export const SignIn = meta.story(
  story(
    `<PortalSignIn :host="host" mode="sign-in" :providers="['google', 'apple', 'github', 'oidc']" :email-password="{ signUp: true, minimumPasswordLength: 8 }" />`
  )
)
export const SignInForTheDesktopApp = meta.story(
  story(
    `<PortalSignIn :host="host" mode="sign-in" :providers="['google']" :email-password="{ signUp: true, minimumPasswordLength: 8 }" returns-to="desktop" />`
  )
)
export const SignInWithAnError = meta.story(
  story(
    `<PortalSignIn :host="host" mode="sign-in" :providers="[]" :email-password="{ signUp: false, minimumPasswordLength: 8 }" error="The email or password is wrong." />`
  )
)
export const SignUpWithApproval = meta.story(
  story(
    `<PortalSignIn :host="host" mode="sign-up" :providers="['google']" :email-password="{ signUp: true, minimumPasswordLength: 8 }" approval-required />`
  )
)
export const SignUpWithTerms = meta.story(
  legalStory(
    `<PortalSignIn :host="host" mode="sign-up" :providers="['google']" :email-password="{ signUp: true, minimumPasswordLength: 8 }" :legal="legal" />`
  )
)
export const AcceptTerms = meta.story(legalStory(`<PortalTerms :host="host" :legal="legal" />`))
export const TermsChangedWhileReading = meta.story(
  legalStory(
    `<PortalTerms :host="host" :legal="legal" error="The terms changed while this page was open. Reload it to read the current version." />`
  )
)
export const CheckYourEmail = meta.story(
  story(`
  <PortalNotice :host="host" heading="Check your email" description="We sent a link to ana@studio.example. Open it on this device to finish creating your account.">
    <template #icon><IconMailCheck class="size-5" /></template>
    <template #actions>
      <AppButton variant="outline">Send again</AppButton>
      <AppButton variant="ghost">Use another email</AppButton>
    </template>
  </PortalNotice>`)
)
export const WaitingForApproval = meta.story(
  story(`
  <PortalNotice :host="host" tone="waiting" heading="Your request is with an administrator" description="We email ana@studio.example when you can sign in. Nothing else to do for now.">
    <template #icon><IconClock class="size-5" /></template>
    <template #actions><AppButton variant="ghost">Sign out</AppButton></template>
  </PortalNotice>`)
)
/** Apple's Hide My Email starts a new account, so the page says how to reach an existing one. */
export const WaitingWithHiddenEmail = meta.story(
  story(`
  <PortalNotice :host="host" tone="waiting" heading="Your request is with an administrator" description="We email cg4k6dj97t@privaterelay.appleid.com when you can sign in. Nothing else to do for now.">
    <template #icon><IconClock class="size-5" /></template>
    <p class="text-center text-xs text-muted">Already have an account here? Sign out and sign in to it as you usually do: Apple hid your email, so this one is new.</p>
    <template #actions><AppButton variant="ghost">Sign out</AppButton></template>
  </PortalNotice>`)
)
export const TwoStep = meta.story(
  story(`<PortalTwoFactor :host="host" method="authenticator" passkeys />`)
)
export const TwoStepRecoveryCode = meta.story(
  story(`<PortalTwoFactor :host="host" method="recovery" error="This code was already used." />`)
)
export const ForgotPassword = meta.story(
  story(`<PortalResetPassword :host="host" step="request" />`)
)
export const ChooseNewPassword = meta.story(
  story(`<PortalResetPassword :host="host" step="choose" />`)
)
export const ApproveDesktopSignIn = meta.story({
  ...story(`<PortalDeviceApproval :host="host" code="WDJB-MJHT" email="ana@studio.example" />`),
  /** The page shows the code from its link to compare with the app's; Approve is one click. */
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('WDJB-MJHT')).toBeVisible()
    await expect(canvas.getByText('Check that the app shows this code')).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Approve' })).toBeEnabled()
  }
})
export const ConnectApp = meta.story({
  ...story(`<PortalAppApproval
    :host="host"
    :app="{ name: 'Studio Assistant', host: 'assistant.studio.example' }"
    access="write"
    offline
    email="ana@studio.example"
    :workspaces="[{ id: 'workspace-1', name: 'Studio' }]"
    workspace="workspace-1"
  />`),
  /** One workspace is chosen already, so Allow is one click; the app's own address is text. */
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('It says it comes from assistant.studio.example.')).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Allow' })).toBeEnabled()
  }
})
export const ConnectAppWithoutWorkspace = meta.story({
  ...story(`<PortalAppApproval
    :host="host"
    :app="{ name: 'Studio Assistant', host: null }"
    access="read"
    :offline="false"
    email="ana@studio.example"
    :workspaces="[]"
    workspace=""
  />`),
  /** An account in no workspace has nothing to give the app, so it can only deny. */
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('You need a workspace first')).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Allow' })).toBeDisabled()
  }
})
export const DesktopSignInApproved = meta.story(
  story(`
  <PortalNotice :host="host" tone="success" heading="You’re signed in" description="Go back to the OpenPencil app; it has already picked this up. You can close this tab.">
    <template #icon><IconCheck class="size-5" /></template>
  </PortalNotice>`)
)
export const DesktopSignInDenied = meta.story(
  story(`
  <PortalNotice :host="host" heading="Sign-in denied" description="The app wasn’t signed in. If you didn’t start this, someone may know your password; change it in your account settings.">
    <template #icon><IconMonitorX class="size-5" /></template>
    <template #actions><AppButton variant="outline">Account settings</AppButton></template>
  </PortalNotice>`)
)
