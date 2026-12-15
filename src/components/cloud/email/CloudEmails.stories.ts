import {
  EMAIL_LOCALES,
  EMAIL_SAMPLES,
  renderTransactionalEmail,
  type EmailLocale,
  type TransactionalEmailKind
} from '@open-pencil/cloud/email'

import preview from '#storybook/preview'

import EmailPreview from './examples/EmailPreview.vue'

type Args = { locale: EmailLocale }

const meta = preview.type<{ args: Args }>().meta({
  title: 'App/Cloud/Email',
  args: { locale: 'en' },
  argTypes: { locale: { control: 'select', options: [...EMAIL_LOCALES] } }
})

/** The sample email of one kind, rendered as Cloud sends it in the chosen language. */
function sample(kind: TransactionalEmailKind) {
  const content = EMAIL_SAMPLES.find((email) => email.kind === kind)
  if (!content) throw new Error(`No sample email of kind ${kind}`)
  return {
    render: (args: Args) => ({
      components: { EmailPreview },
      setup: () => ({ render: () => renderTransactionalEmail(content, args.locale) }),
      template: '<EmailPreview :render="render" />'
    })
  }
}

export const DocumentInvitation = meta.story(sample('document-invitation'))
export const WorkspaceInvitation = meta.story(sample('workspace-invitation'))
export const EnrollmentRequested = meta.story(sample('enrollment-requested'))
export const EnrollmentApproved = meta.story(sample('enrollment-approved'))
export const EnrollmentRejected = meta.story(sample('enrollment-rejected'))
export const EnrollmentRevoked = meta.story(sample('enrollment-revoked'))
export const EnrollmentNotification = meta.story(sample('admin-enrollment-notification'))
export const EmailVerification = meta.story(sample('email-verification'))
export const PasswordReset = meta.story(sample('password-reset'))
export const PasswordChanged = meta.story(sample('password-changed'))
export const EmailChangeRequested = meta.story(sample('email-change-requested'))
export const NewSignIn = meta.story(sample('new-sign-in'))
export const TwoStepChanged = meta.story(sample('two-step-changed'))
export const DocumentReport = meta.story(sample('document-report'))
export const StorageLimitReached = meta.story(sample('storage-limit-reached'))
