/** @jsxImportSource react */
import { STATES } from '../variants'
import { type Args, binary, ui } from './support'

const Tabs = ui('tabs', 'Tabs')
const TabsList = ui('tabs', 'TabsList')
const TabsTrigger = ui('tabs', 'TabsTrigger')
const TabsContent = ui('tabs', 'TabsContent')

const TABS = [
  ['Account', 'Make changes to your account here.'],
  ['Password', 'Change your password here.']
]

export default { title: 'shadcn/Tabs', args: { selected: false, disabled: false } }

/**
 * A tab chosen and not, in every state: a tab is chosen by the tabs it is in, so each variant has
 * a list of its own that draws no box, and is a `Tabs.Tab`, a trigger with a selected look of
 * its own.
 */
export const Tab = {
  parameters: {
    openpencil: {
      set: 'Tab',
      variants: { selected: 'Selected' },
      states: STATES,
      behaviour: binary('Selected'),
      element: 'Tabs.Tab',
      root: '[data-slot=tabs-trigger]',
      cell: { width: 112, height: 48 }
    }
  },
  render: (args: Args) => (
    <Tabs className="contents" defaultValue={args.selected ? 'tab' : 'other'}>
      <TabsList className="contents">
        <TabsTrigger value="tab" className="h-8 flex-none" disabled={args.disabled}>
          {TABS[0][0]}
        </TabsTrigger>
      </TabsList>
    </Tabs>
  )
}

/** Tabs with their panels, each trigger an instance of the Tab set, chosen as the tabs choose it. */
export const Group = {
  parameters: {
    openpencil: {
      behaviour: {},
      reka: 'Tabs',
      instances: [
        {
          selector: '[data-slot=tabs-trigger]',
          of: 'Tab',
          variant: {
            Selected: { attribute: 'data-state', values: { active: 'On', inactive: 'Off' } },
            State: 'Default'
          }
        }
      ]
    }
  },
  render: () => (
    <Tabs defaultValue={TABS[0][0]} className="w-96">
      <TabsList>
        {TABS.map(([tab]) => (
          <TabsTrigger key={tab} value={tab}>
            {tab}
          </TabsTrigger>
        ))}
      </TabsList>
      {TABS.map(([tab, panel]) => (
        <TabsContent key={tab} value={tab}>
          {panel}
        </TabsContent>
      ))}
    </Tabs>
  )
}
