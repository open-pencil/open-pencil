import type { CommentThread } from '@open-pencil/scene-graph'

import preview from '#storybook/preview'

import CommentListItem from './CommentListItem.vue'
import CommentPin from './CommentPin.vue'
import { discussed, long, resolved } from './examples/threads'

type Args = {
  thread: CommentThread
  number: number
  pageName: string
  active: boolean
  unread?: boolean
}

const meta = preview.type<{ args: Args }>().meta({
  title: 'App/Editor/Comments/List Item',
  component: CommentListItem,
  tags: ['autodocs'],
  args: { thread: discussed, number: 4, pageName: 'Checkout', active: false },
  render: (args) => ({
    components: { CommentListItem },
    setup: () => ({ args }),
    template: '<ul class="w-64 bg-panel"><CommentListItem v-bind="args" /></ul>'
  })
})

/** Who took part, where, and a plain preview of the Markdown. */
export const Discussed = meta.story()

export const Active = meta.story({ args: { active: true } })

/** Something in the thread the account has not read yet. */
export const Unread = meta.story({ args: { unread: true } })

export const Resolved = meta.story({ args: { thread: resolved, number: 2 } })

export const LongText = meta.story({ args: { thread: long, number: 7 } })

/** Pins as they sit on the canvas: an author's avatar, open, resolved, unread, and one being written. */
export const Pins = meta.story({
  render: () => ({
    components: { CommentPin },
    setup: () => ({ discussed }),
    template: `
      <div class="relative h-24 w-90 rounded-lg bg-canvas">
        <CommentPin :author="discussed.author" :color="discussed.authorColor" aria-label="Dana Scully" class="top-16 left-6" />
        <CommentPin :author="discussed.author" :color="discussed.authorColor" active aria-label="Dana Scully, open" class="top-16 left-24" />
        <CommentPin :author="discussed.author" :color="discussed.authorColor" resolved aria-label="Dana Scully, resolved" class="top-16 left-42" />
        <CommentPin :author="discussed.author" :color="discussed.authorColor" unread aria-label="Unread, Dana Scully" class="top-16 left-60" />
        <CommentPin draft aria-hidden="true" tabindex="-1" class="top-16 left-78" />
      </div>
    `
  })
})
