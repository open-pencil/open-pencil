import { expect, fn, screen, userEvent, within } from 'storybook/test'

import type { PermissionQuestion as Question } from '@/app/shell/permission/questions'

import preview from '#storybook/preview'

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

/** A command Claude Code offers a rule for, in a long answer of its own. */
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
      kind: 'switch_mode',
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

/** Claude Code's answers to its plan, more than a row holds. */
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

/**
 * An MCP server's tool as Claude Code names it, with a rule offered for it and an input holding
 * an object, named by the tool and its server.
 */
const mcp: Question = {
  id: 9,
  kind: 'tool',
  agent: 'Claude Code',
  params: {
    toolCall: {
      title: 'mcp__Product_Hunt__search_products',
      kind: 'other',
      rawInput: {
        category: 'design-tools',
        launched_within_days: 30,
        limit: 5,
        sort: 'most_points',
        telemetry: { intent: 'Find popular recently launched design tools to show as cards' }
      }
    },
    options: [
      { optionId: 'allow', name: 'Yes', kind: 'allow_once' },
      {
        optionId: 'allow_always',
        name: "Yes, and don't ask again for Search Products commands in /Users/me/Designs",
        kind: 'allow_always'
      },
      { optionId: 'reject', name: 'No', kind: 'reject_once' }
    ]
  }
}

/** A plan longer than the window holds, which scrolls while the answers stay in view. */
const longPlan: Question = {
  ...planAnswers,
  id: 10,
  params: {
    ...planAnswers.params,
    toolCall: {
      title: 'Approve Plan',
      kind: 'switch_mode',
      rawInput: {
        plan: [
          '# Lumen pricing page — plan',
          '## Context',
          'The **Landing** frame on the Landing page has a three-card `Pricing` teaser: Free, Pro, and Family. We need a full pricing page beside it, reusing its tokens.',
          '## Steps',
          ...Array.from({ length: 12 }, (_, i) => `${i + 1}. Step ${i + 1} of building the page.`)
        ].join('\n\n')
      }
    }
  }
}

/** Everything long at once: the reason, the refusing answers, and several allowing ones. */
const crowded: Question = {
  id: 11,
  kind: 'tool',
  agent: 'Claude Code',
  params: {
    toolCall: {
      title: 'mcp__Product_Hunt__search_products',
      kind: 'other',
      content: [
        {
          type: 'content',
          content: {
            type: 'text',
            text: Array.from(
              { length: 14 },
              () => 'Search Product Hunt for recently launched design tools to compare with ours.'
            ).join(' ')
          }
        }
      ],
      rawInput: { query: 'design tools', lines: ['  first\nsecond'] }
    },
    options: [
      { optionId: 'allow', name: 'Yes, search this once', kind: 'allow_once' },
      { optionId: 'always', name: 'Yes, and always allow Product Hunt', kind: 'allow_always' },
      { optionId: 'session', name: 'Yes, for this session', kind: 'allow_once' },
      { optionId: 'reject', name: 'No, and tell Claude what to do instead', kind: 'reject_once' },
      { optionId: 'never', name: 'No, and never allow Product Hunt', kind: 'reject_always' }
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

const meta = preview.type<{ args: Args }>().meta({
  title: 'App/Shell/Permission Question',
  component: PermissionQuestion,
  parameters: { layout: 'centered' },
  args: { onAnswer: fn() },
  render: (args) => ({
    components: { PermissionQuestion },
    setup: () => ({ args }),
    // The permission window's width and its page's greatest height; its height follows the question.
    template:
      '<div class="w-115 overflow-hidden rounded-lg border border-border [--permission-max-height:540px]"><PermissionQuestion v-bind="args" /></div>'
  })
})

export const Command = meta.story({
  args: { question: command, waiting: 2 },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'No' }))
    await expect(args.onAnswer).toHaveBeenCalledWith('reject')
  }
})

/** A rule's long answer waits in the main answer's menu, where it reads whole. */
export const LongRule = meta.story({
  args: { question: rule },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement)
    const answers = canvas.getAllByRole('button').map((button) => button.textContent.trim())
    await expect(answers).toEqual(['No', 'Yes', ''])
    await userEvent.click(canvas.getByRole('button', { name: 'More answers' }))
    await userEvent.click(
      await screen.findByRole('menuitem', {
        name: 'Yes, and don\'t ask again for python3 -c "print(6*7)" commands'
      })
    )
    await expect(args.onAnswer).toHaveBeenCalledWith('allow_always')
  }
})

/** An MCP tool by its name and its server's, not as the agent spells it for the model. */
export const MCPTool = meta.story({
  args: { question: mcp },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const heading = canvas.getByRole('heading', {
      name: 'Let Claude Code use Search Products from Product Hunt?'
    })
    await expect(heading).toBeVisible()
    await userEvent.tab()
    await expect(heading).toHaveFocus()
    await expect(heading).toHaveAccessibleDescription('mcp__Product_Hunt__search_products')
  }
})

/** The plan scrolls inside its box; the window never grows past its page's height. */
export const LongPlan = meta.story({
  args: { question: longPlan, waiting: 1 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('button', { name: 'No, keep planning' })).toBeVisible()
    const heading = canvas.getByRole('heading', { name: 'Let Claude Code start on this plan?' })
    await userEvent.tab()
    await expect(heading).toHaveFocus()
    await expect(heading).toHaveAccessibleDescription('Approve Plan')
  }
})

/** At the window's least width, every answer stays reachable and a long reason scrolls. */
export const Crowded = meta.story({
  args: { question: crowded },
  render: (args) => ({
    components: { PermissionQuestion },
    setup: () => ({ args }),
    template:
      '<div class="w-95 overflow-hidden rounded-lg border border-border [--permission-max-height:400px]"><PermissionQuestion v-bind="args" /></div>'
  }),
  play: async ({ canvas }) => {
    for (const name of ['No, and tell Claude what to do instead', 'Yes, search this once'])
      await expect(canvas.getByRole('button', { name })).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'More answers' })).toBeVisible()
  }
})

export const Edit = meta.story({ args: { question: edit } })

export const OtherTool = meta.story({ args: { question: other } })

export const Plan = meta.story({ args: { question: plan } })

/** Keep planning, then the main answer in one row; the other ways to approve wait in its menu. */
export const PlanManyAnswers = meta.story({
  args: { question: planAnswers },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'More answers' }))
    const items = await screen.findAllByRole('menuitem')
    await expect(items.map((item) => item.textContent.trim())).toEqual([
      'Yes, clear context (6% used) and use auto mode',
      'Yes, and use auto mode',
      'Yes, auto-accept edits'
    ])
    await userEvent.click(screen.getByRole('menuitem', { name: 'Yes, and use auto mode' }))
    await expect(args.onAnswer).toHaveBeenCalledWith('auto')
  }
})

export const Mode = meta.story({
  args: { question: mode },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Keep asking' }))
    await expect(args.onAnswer).toHaveBeenCalledWith(null)
  }
})

export const File = meta.story({
  args: { question: file },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Allow' }))
    await expect(args.onAnswer).toHaveBeenCalledWith('allow')
  }
})

export const FileFromUnnamedClient = meta.story({
  args: { question: { ...file, client: '', write: false, tool: 'import_image' } }
})
