import { expect, fn, waitFor, within } from 'storybook/test'
import { ref } from 'vue'

import type { ReportDocumentProblem } from '@/app/reports/build'
import type { ReportSendFailure } from '@/app/reports/send'

import preview from '#storybook/preview'

import ReportDialog from './ReportDialog.vue'

type Args = {
  kind: 'error' | 'problem'
  note: string
  hasDocument: boolean
  preparingDocument: boolean
  documentProblem: ReportDocumentProblem | null
  canSend: boolean
  sending: boolean
  failure: ReportSendFailure | null
  onSend: () => void
}

const errorPreview = JSON.stringify(
  {
    kind: 'error',
    exceptions: [
      {
        type: 'TypeError',
        value: 'nodes.map is not a function',
        mechanism: { handled: false, synthetic: false, type: 'window' },
        stacktrace: {
          type: 'raw',
          frames: [
            {
              platform: 'web:javascript',
              filename: 'tauri://localhost/assets/index-a1b2c3d4.js',
              function: 'Le',
              lineno: 1,
              colno: 52114,
              in_app: true
            }
          ]
        }
      }
    ],
    version: '0.17.0',
    platform: 'macos',
    arch: 'arm64',
    app: 'desktop',
    browser: 'unknown'
  },
  null,
  2
)

const meta = preview.type<{ args: Args }>().meta({
  title: 'App/Shell/Report a Problem',
  tags: ['autodocs'],
  args: {
    kind: 'error',
    note: '',
    hasDocument: true,
    preparingDocument: false,
    documentProblem: null,
    canSend: true,
    sending: false,
    failure: null,
    onSend: fn()
  },
  render: (args) => ({
    components: { ReportDialog },
    setup: () => ({
      args,
      note: ref(args.note),
      email: ref(''),
      includeActivity: ref(true),
      attachDocument: ref(false),
      preview: errorPreview
    }),
    template: `
      <div class="h-170">
        <ReportDialog
          :open="true"
          v-model:note="note"
          v-model:email="email"
          v-model:include-activity="includeActivity"
          v-model:attach-document="attachDocument"
          :kind="args.kind"
          :has-document="args.hasDocument"
          :preparing-document="args.preparingDocument"
          :document-problem="args.documentProblem"
          :preview="preview"
          :can-send="args.canSend"
          :sending="args.sending"
          :failure="args.failure"
          @send="args.onSend"
        />
      </div>`
  })
})

export const Error = meta.story()
export const Problem = meta.story({
  args: { kind: 'problem', note: 'Text jumps when I resize the frame.' }
})
export const ProblemWithoutDescription = meta.story({
  args: { kind: 'problem', canSend: false },
  play: async ({ canvasElement }) => {
    // The dialog renders in a portal on the document body.
    const body = within(canvasElement.ownerDocument.body)
    await waitFor(() => expect(body.getByRole('button', { name: 'Send report' })).toBeDisabled())
  }
})
export const Sending = meta.story({ args: { sending: true } })
export const ReportFailed = meta.story({ args: { failure: 'report' } })
export const UploadFailed = meta.story({ args: { failure: 'files' } })
export const DocumentFailed = meta.story({ args: { documentProblem: 'failed' } })
export const DocumentTooLarge = meta.story({
  args: { documentProblem: 'too-large', canSend: false },
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body)
    await waitFor(() => expect(body.getByText(/larger than 50\.0 MiB/)).toBeVisible())
  }
})
