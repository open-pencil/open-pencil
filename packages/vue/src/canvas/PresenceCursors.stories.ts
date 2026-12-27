import preview from '#storybook/preview'

import PresenceCursors from './examples/PresenceCursors.vue'

type Args = {
  person: string
  personColor: string
  agent: string
  otherAgent: string
  otherColor: string
  zoom: number
}

const meta = preview.type<{ args: Args }>().meta({
  title: 'Vue SDK/Canvas/Presence Cursors',
  component: PresenceCursors,
  parameters: {
    docs: {
      description: {
        component:
          'People draw as arrows filled with their color; agents in the color of the person running them, with an outlined label that starts with a sparkle, and what they edit outlined.'
      }
    }
  },
  args: {
    person: 'Ana',
    personColor: '#eb574a',
    agent: 'Fern',
    otherAgent: 'Orbit',
    otherColor: '#338cf2',
    zoom: 1
  },
  argTypes: {
    personColor: { control: 'color' },
    otherColor: { control: 'color' },
    zoom: { control: { type: 'range', min: 0.25, max: 4, step: 0.25 } }
  }
})

export const Room = meta.story()

export const LongNames = meta.story({
  args: {
    person: 'A collaborator with a very long display name',
    agent: 'An agent callsign far longer than any we hand out'
  }
})

export const ZoomedIn = meta.story({
  args: { zoom: 2 }
})
