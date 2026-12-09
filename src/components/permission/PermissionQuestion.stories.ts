import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, fn, userEvent, within } from 'storybook/test'

import type { PermissionQuestion as Question } from '@/app/shell/permission/questions'

import PermissionQuestion from './PermissionQuestion.vue'

const answers = [
  { optionId: 'once', name: 'Yes', kind: 'allow_once' },
  { optionId: 'always', name: 'Always allow', kind: 'allow_always' },
  { optionId: 'reject', name: 'No', kind: 'reject_once' }
]

/** A shell command, as Claude Code's adapter reports one: its title is the command. */
const command: Question = {
  id: 1,
  kind: 'tool',
  agent: 'Claude Code',
  params: {
    toolCall: {
      title: 'touch op-boundary-probe.txt && ls',
      kind: 'execute',
      content: [
        {
          type: 'content',
          content: { type: 'text', text: 'Create an empty probe file and list the directory' }
        }
      ],
      rawInput: {
        command: 'touch op-boundary-probe.txt && ls',
        description: 'Create an empty probe file and list the directory'
      }
    },
    options: answers
  }
}

/** A command Claude Code offers a rule for, whose long answer shortens to keep one row. */
const rule: Question = {
  id: 7,
  kind: 'tool',
  agent: 'Claude Code',
  params: {
    toolCall: {
      title: 'python3 -c "print(6*7)"',
      kind: 'execute',
      rawInput: { command: 'python3 -c "print(6*7)"', description: 'Print the result of 6 times 7' }
    },
    options: [
      { optionId: 'allow', name: 'Yes', kind: 'allow_once' },
      {
        optionId: 'allow_always',
        name: 'Yes, and don\'t ask again for python3 -c "print(6*7)" commands',
        kind: 'allow_always'
      },
      { optionId: 'reject', name: 'No', kind: 'reject_once' }
    ]
  }
}

/** A file edit, named by the file it changes. */
const edit: Question = {
  id: 5,
  kind: 'tool',
  agent: 'Codex',
  params: {
    toolCall: {
      title: 'Edit /Users/me/Designs/notes.md',
      kind: 'edit',
      locations: [{ path: '/Users/me/Designs/notes.md' }],
      rawInput: {
        file_path: '/Users/me/Designs/notes.md',
        old_string: 'Draft',
        new_string: 'Final'
      }
    },
    options: answers.filter((answer) => answer.kind !== 'allow_always')
  }
}

/** A tool of no kind the window knows, shown by its input's fields. */
const other: Question = {
  id: 6,
  kind: 'tool',
  agent: 'Gemini CLI',
  params: {
    toolCall: {
      title: 'linear.create_issue',
      kind: 'other',
      rawInput: { team: 'Design', title: 'Card spacing', labels: ['ui', 'bug'] }
    },
    options: answers
  }
}

/** Claude Code leaving Plan mode: the plan it asks to carry out, and its ways to approve it. */
const plan: Question = {
  id: 2,
  kind: 'tool',
  agent: 'Claude Code',
  params: {
    toolCall: {
      title: 'Approve Plan',
      rawInput: {
        plan: '# Pricing card\n\n## Plan\n1. Read the page to find free space.\n2. Render a 320×420 card with a **title**, a price, and a button.\n3. Select it and zoom to it.'
      }
    },
    options: [
      { optionId: 'default', name: 'Yes, manually approve edits', kind: 'allow_once' },
      { optionId: 'auto', name: 'Yes, and use auto mode', kind: 'allow_once' },
      { optionId: 'plan', name: 'No, keep planning', kind: 'reject_once' }
    ]
  }
}

/** Claude Code's answers to its plan, more than a row holds, which stack with their labels whole. */
const planAnswers: Question = {
  ...plan,
  id: 8,
  params: {
    ...plan.params,
    options: [
      { optionId: 'default', name: 'Yes, manually approve edits', kind: 'allow_once' },
      {
        optionId: 'clear-auto',
        name: 'Yes, clear context (6% used) and use auto mode',
        kind: 'allow_once'
      },
      { optionId: 'auto', name: 'Yes, and use auto mode', kind: 'allow_once' },
      { optionId: 'accept', name: 'Yes, auto-accept edits', kind: 'allow_once' },
      { optionId: 'plan', name: 'No, keep planning', kind: 'reject_once' }
    ]
  }
}

/** A switch to a mode that never asks, by the name the agent gives it. */
const mode: Question = { id: 3, kind: 'mode', agent: 'Codex', mode: 'Full access' }

const file: Question = {
  id: 4,
  kind: 'file',
  client: 'claude-code',
  tool: 'save_document',
  write: true,
  path: '/Users/me/Designs/pricing.fig'
}

type Args = { question: Question; waiting?: number; onAnswer?: (option: string | null) => void }
type Story = StoryObj<Args>

const meta = {
  title: 'App/Shell/Permission Question',
  component: PermissionQuestion,
  parameters: { layout: 'centered' },
  args: { onAnswer: fn() },
  render: (args) => ({
    components: { PermissionQuestion },
    setup: () => ({ args }),
    // The permission window's width; its height follows the question.
    template:
      '<div class="w-115 overflow-hidden rounded-lg border border-border"><PermissionQuestion v-bind="args" /></div>'
  })
} satisfies Meta<Args>

export default meta

export const Command: Story = {
  args: { question: command, waiting: 2 },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'No' }))
    await expect(args.onAnswer).toHaveBeenCalledWith('reject')
  }
}

export const LongRule: Story = { args: { question: rule } }

export const Edit: Story = { args: { question: edit } }

export const OtherTool: Story = { args: { question: other } }

export const Plan: Story = { args: { question: plan } }

/** Every answer reads in full, the main one first and keep planning last. */
export const PlanManyAnswers: Story = {
  args: { question: planAnswers, onAnswer: fn() },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement)
    const answers = canvas.getAllByRole('button').map((button) => button.textContent.trim())
    await expect(answers).toEqual([
      'Yes, manually approve edits',
      'Yes, clear context (6% used) and use auto mode',
      'Yes, and use auto mode',
      'Yes, auto-accept edits',
      'No, keep planning'
    ])
    await userEvent.click(canvas.getByRole('button', { name: 'Yes, and use auto mode' }))
    await expect(args.onAnswer).toHaveBeenCalledWith('auto')
  }
}

export const Mode: Story = {
  args: { question: mode },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Keep asking' }))
    await expect(args.onAnswer).toHaveBeenCalledWith(null)
  }
}

export const File: Story = {
  args: { question: file },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Allow' }))
    await expect(args.onAnswer).toHaveBeenCalledWith('allow')
  }
}

export const FileFromUnnamedClient: Story = {
  args: { question: { ...file, client: '', write: false, tool: 'import_image' } }
}
