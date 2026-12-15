import { expect, fn, userEvent, waitFor, within } from 'storybook/test'

import preview from '#storybook/preview'

import AppCopyButton from './AppCopyButton.vue'

type AppCopyButtonStoryArgs = {
  value: string | (() => Promise<string>)
  label: string
  copiedLabel: string
  icon: boolean
  variant: 'solid' | 'outline' | 'soft' | 'subtle' | 'ghost' | 'link'
  onCopied: () => void
  onFailed: (error: unknown) => void
}

const meta = preview.type<{ args: AppCopyButtonStoryArgs }>().meta({
  title: 'Design System/Actions/Copy Button',
  component: AppCopyButton,
  args: {
    value: 'npx @open-pencil/mcp',
    label: 'Copy command',
    copiedLabel: 'Copied',
    icon: false,
    variant: 'outline',
    onCopied: fn(),
    onFailed: fn()
  },
  render: (args) => ({
    components: { AppCopyButton },
    setup: () => ({ args }),
    template: '<div class="flex items-center gap-3 p-6"><AppCopyButton v-bind="args" /></div>'
  })
})

/** It says it copied in place, then goes back to its label. */
export const Labelled = meta.story({
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Copy command' }))
    await expect(await canvas.findByRole('button', { name: 'Copied' })).toBeVisible()
    await expect(args.onCopied).toHaveBeenCalledOnce()
  }
})

export const Icon = meta.story({ args: { icon: true, label: 'Copy response' } })

/** Text built when clicked, such as an export, is read then. */
export const BuiltWhenClicked = meta.story({
  args: { value: async () => 'A report read when copied', label: 'Copy report' }
})

/**
 * A failure to build the text is the owner's to report, and the button does not say it copied,
 * even right after an earlier copy that did.
 */
export const Failed = meta.story({
  args: { label: 'Copy report' },
  render: (args) => ({
    components: { AppCopyButton },
    setup: () => {
      // The report can be read until it has been copied once; after that, reading it fails.
      let read = false
      const value = () =>
        read ? Promise.reject(new Error('Export failed')) : Promise.resolve('A report')
      const copied = () => {
        read = true
        args.onCopied()
      }
      return { args, value, copied }
    },
    template:
      '<div class="flex items-center gap-3 p-6"><AppCopyButton v-bind="args" :value="value" @copied="copied" /></div>'
  }),
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Copy report' }))
    await userEvent.click(await canvas.findByRole('button', { name: 'Copied' }))
    await waitFor(() => expect(args.onFailed).toHaveBeenCalledOnce())
    await expect(canvas.getByRole('button', { name: 'Copy report' })).toBeVisible()
  }
})
