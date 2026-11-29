/** @jsxImportSource react */
/**
 * How each shadcn/ui component is drawn as a set of its variants, by the module it is in: in every
 * interaction state, with controls built on a Radix root marked with the behaviour they bind.
 */
import type { ComponentType, ReactElement } from 'react'

import type { KitBehaviour, KitCell, KitComponentProps, KitMarks } from '../kit'
import {
  ALERT_STYLES,
  AVATAR_SIZES,
  BADGE_STYLES,
  BUTTON_SIZES,
  BUTTON_STYLES,
  named,
  OFF_ON,
  STATES,
  TOGGLE_STYLES
} from './variants'

/** A control's checked or pressed value, bound to its `Checked` or `Pressed` variants. */
const checked = (property: string): KitBehaviour => ({
  values: { value: { property, on: 'On', off: 'Off' } },
  states: 'State'
})

export type UI = (name: string) => ComponentType<KitComponentProps>

/**
 * A component's set: its variants, or, when they vary by state, a row of cells of one size per
 * `rows` label, one cell per state.
 */
export interface SetDrawing {
  /** The set's name, when it is not the component's own, as a group's item's set is. */
  name?: string
  rows?: string[]
  cell?: KitCell
  variants: ReactElement[]
}

/** Every value of each property, combined in order, as one label per row. */
const rowsOf = (...properties: (readonly string[])[]): string[] =>
  properties.reduce<string[]>(
    (rows, values) =>
      rows.flatMap((row) => values.map((value) => (row ? `${row} · ${value}` : value))),
    ['']
  )

/** How each component's set is drawn, by the module it is in. */
export const SETS: Record<string, (ui: UI, marks: KitMarks) => SetDrawing | SetDrawing[]> = {
  'radio-group': (ui, { variant, instance }) => {
    const RadioGroup = ui('RadioGroup')
    const RadioGroupItem = ui('RadioGroupItem')
    const options = ['Default', 'Comfortable', 'Compact']
    return [
      {
        name: 'Radio',
        rows: [...OFF_ON],
        cell: { width: 96, height: 40 },
        // A radio is checked by the group it is in, so each variant has a group of its own that
        // draws no box.
        variants: OFF_ON.flatMap((value) =>
          STATES.map((state) => (
            <RadioGroup
              key={`${value}${state}`}
              className="contents"
              defaultValue={value === 'On' ? 'item' : undefined}
            >
              <RadioGroupItem
                value="item"
                {...variant(
                  { Checked: value, State: state },
                  { state, behaviour: checked('Checked') }
                )}
              />
            </RadioGroup>
          ))
        )
      },
      {
        variants: [
          <RadioGroup
            key="group"
            defaultValue="Comfortable"
            {...variant({ Type: 'Default' }, { behaviour: {} })}
          >
            {options.map((option) => (
              <RadioGroupItem
                key={option}
                value={option}
                {...instance('Radio', {
                  Checked: option === 'Comfortable' ? 'On' : 'Off',
                  State: 'Default'
                })}
              />
            ))}
          </RadioGroup>
        ]
      }
    ]
  },
  'toggle-group': (ui, { variant, instance }) => {
    const ToggleGroup = ui('ToggleGroup')
    const ToggleGroupItem = ui('ToggleGroupItem')
    const options = ['Bold', 'Italic', 'Underline']
    return [
      {
        name: 'Toggle Group Item',
        rows: [...OFF_ON],
        cell: { width: 112, height: 48 },
        variants: OFF_ON.flatMap((value) =>
          STATES.map((state) => (
            <ToggleGroup
              key={`${value}${state}`}
              type="single"
              className="contents"
              defaultValue={value === 'On' ? 'item' : undefined}
            >
              <ToggleGroupItem
                value="item"
                {...variant(
                  { Pressed: value, State: state },
                  { state, behaviour: checked('Pressed') }
                )}
              >
                Item
              </ToggleGroupItem>
            </ToggleGroup>
          ))
        )
      },
      {
        variants: [
          <ToggleGroup
            key="group"
            type="single"
            defaultValue="Bold"
            {...variant({ Type: 'Default' }, { behaviour: {} })}
          >
            {options.map((option) => (
              <ToggleGroupItem
                key={option}
                value={option}
                {...instance('Toggle Group Item', {
                  Pressed: option === 'Bold' ? 'On' : 'Off',
                  State: 'Default'
                })}
              >
                {option}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        ]
      }
    ]
  },
  accordion: (ui, { variant, instance }) => {
    const Accordion = ui('Accordion')
    const AccordionItem = ui('AccordionItem')
    const AccordionTrigger = ui('AccordionTrigger')
    const AccordionContent = ui('AccordionContent')
    const open = { values: { open: { property: 'Open', on: 'On', off: 'Off' } } }
    const questions = [
      ['Is it accessible?', 'Yes. It adheres to the WAI-ARIA design pattern.'],
      ['Is it styled?', 'Yes. It comes with default styles that match the other components.'],
      ['Is it animated?', "Yes. It's animated by default, but you can disable it if you prefer."]
    ]
    return [
      {
        name: 'Accordion Item',
        // An item is opened by the accordion it is in, so each variant has one of its own that
        // draws no box. Every item but the last has a border below it.
        variants: OFF_ON.flatMap((border) =>
          OFF_ON.map((value) => (
            <Accordion
              key={`${border}${value}`}
              type="single"
              collapsible
              className="contents"
              defaultValue={value === 'On' ? 'item' : undefined}
            >
              <AccordionItem
                value="item"
                className={border === 'On' ? 'w-80 border-b' : 'w-80'}
                {...variant({ Border: border, Open: value }, { behaviour: open })}
              >
                <AccordionTrigger>{questions[0][0]}</AccordionTrigger>
                <AccordionContent>{questions[0][1]}</AccordionContent>
              </AccordionItem>
            </Accordion>
          ))
        )
      },
      {
        variants: [
          <Accordion
            key="accordion"
            type="single"
            collapsible
            defaultValue={questions[0][0]}
            className="w-80"
            {...variant({ Type: 'Default' }, { behaviour: {} })}
          >
            {questions.map(([question, answer], index) => (
              <AccordionItem
                key={question}
                value={question}
                {...instance('Accordion Item', {
                  Border: index < questions.length - 1 ? 'On' : 'Off',
                  Open: index === 0 ? 'On' : 'Off'
                })}
              >
                <AccordionTrigger>{question}</AccordionTrigger>
                <AccordionContent>{answer}</AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        ]
      }
    ]
  },
  tabs: (ui, { variant, instance }) => {
    const Tabs = ui('Tabs')
    const TabsList = ui('TabsList')
    const TabsTrigger = ui('TabsTrigger')
    const TabsContent = ui('TabsContent')
    const tabs = [
      ['Account', 'Make changes to your account here.'],
      ['Password', 'Change your password here.']
    ]
    return [
      {
        name: 'Tab',
        rows: [...OFF_ON],
        cell: { width: 112, height: 48 },
        // A tab is chosen by the tabs it is in, so each variant has a list of its own that draws
        // no box, and is a `Tabs.Tab`, a trigger with a selected look of its own.
        variants: OFF_ON.flatMap((value) =>
          STATES.map((state) => (
            <Tabs
              key={`${value}${state}`}
              className="contents"
              defaultValue={value === 'On' ? 'tab' : 'other'}
            >
              <TabsList className="contents">
                <TabsTrigger
                  value="tab"
                  className="h-8 flex-none"
                  {...variant(
                    { Selected: value, State: state },
                    { state, behaviour: checked('Selected'), element: 'Tabs.Tab' }
                  )}
                >
                  {tabs[0][0]}
                </TabsTrigger>
              </TabsList>
            </Tabs>
          ))
        )
      },
      {
        variants: [
          <Tabs
            key="tabs"
            defaultValue={tabs[0][0]}
            className="w-96"
            {...variant({ Type: 'Default' }, { behaviour: {} })}
          >
            <TabsList>
              {tabs.map(([tab], index) => (
                <TabsTrigger
                  key={tab}
                  value={tab}
                  {...instance('Tab', { Selected: index === 0 ? 'On' : 'Off', State: 'Default' })}
                >
                  {tab}
                </TabsTrigger>
              ))}
            </TabsList>
            {tabs.map(([tab, panel]) => (
              <TabsContent key={tab} value={tab}>
                {panel}
              </TabsContent>
            ))}
          </Tabs>
        ]
      }
    ]
  },
  button: (ui, { variant }) => {
    const Button = ui('Button')
    return {
      rows: rowsOf(BUTTON_STYLES.map(named), BUTTON_SIZES.map(named)),
      cell: { width: 136, height: 52 },
      variants: BUTTON_STYLES.flatMap((style) =>
        BUTTON_SIZES.flatMap((size) =>
          STATES.map((state) => (
            <Button
              key={`${style}${size}${state}`}
              variant={style}
              size={size}
              {...variant({ Variant: named(style), Size: named(size), State: state }, { state })}
            >
              Button
            </Button>
          ))
        )
      )
    }
  },
  badge: (ui, { variant }) => {
    const Badge = ui('Badge')
    return {
      variants: BADGE_STYLES.map((style) => (
        <Badge key={style} variant={style} {...variant({ Variant: named(style) })}>
          Badge
        </Badge>
      ))
    }
  },
  switch: (ui, { variant }) => {
    const Switch = ui('Switch')
    return {
      rows: [...OFF_ON],
      cell: { width: 96, height: 40 },
      variants: OFF_ON.flatMap((value) =>
        STATES.map((state) => (
          <Switch
            key={`${value}${state}`}
            defaultChecked={value === 'On'}
            {...variant({ Checked: value, State: state }, { state, behaviour: checked('Checked') })}
          />
        ))
      )
    }
  },
  checkbox: (ui, { variant }) => {
    const Checkbox = ui('Checkbox')
    return {
      rows: [...OFF_ON],
      cell: { width: 96, height: 40 },
      variants: OFF_ON.flatMap((value) =>
        STATES.map((state) => (
          <Checkbox
            key={`${value}${state}`}
            defaultChecked={value === 'On'}
            {...variant({ Checked: value, State: state }, { state, behaviour: checked('Checked') })}
          />
        ))
      )
    }
  },
  toggle: (ui, { variant }) => {
    const Toggle = ui('Toggle')
    return {
      rows: rowsOf(TOGGLE_STYLES.map(named), OFF_ON),
      cell: { width: 112, height: 52 },
      variants: TOGGLE_STYLES.flatMap((style) =>
        OFF_ON.flatMap((value) =>
          STATES.map((state) => (
            <Toggle
              key={`${style}${value}${state}`}
              variant={style}
              defaultPressed={value === 'On'}
              {...variant(
                { Variant: named(style), Pressed: value, State: state },
                { state, behaviour: checked('Pressed') }
              )}
            >
              Bold
            </Toggle>
          ))
        )
      )
    }
  },
  slider: (ui, { variant }) => {
    const Slider = ui('Slider')
    return {
      rows: ['Default'],
      cell: { width: 248, height: 40 },
      variants: STATES.map((state) => (
        <Slider
          key={state}
          defaultValue={[50]}
          className="w-60"
          {...variant(
            { State: state },
            { state, behaviour: { numbers: { value: { default: 50 } }, states: 'State' } }
          )}
        />
      ))
    }
  },
  progress: (ui, { variant }) => {
    const Progress = ui('Progress')
    return {
      variants: [
        <Progress
          key="progress"
          value={60}
          className="w-60"
          {...variant({ Type: 'Default' }, { behaviour: { numbers: { value: { default: 60 } } } })}
        />
      ]
    }
  },
  input: (ui, { variant }) => {
    const Input = ui('Input')
    return {
      rows: ['Default'],
      cell: { width: 248, height: 48 },
      variants: STATES.map((state) => (
        <Input
          key={state}
          placeholder="Email"
          className="w-60"
          {...variant({ State: state }, { state })}
        />
      ))
    }
  },
  textarea: (ui, { variant }) => {
    const Textarea = ui('Textarea')
    return {
      rows: ['Default'],
      cell: { width: 248, height: 96 },
      variants: STATES.map((state) => (
        <Textarea
          key={state}
          placeholder="Type your message here."
          className="w-60"
          {...variant({ State: state }, { state })}
        />
      ))
    }
  },
  label: (ui, { variant }) => {
    const Label = ui('Label')
    return {
      variants: [
        <Label key="label" {...variant({ Type: 'Default' })}>
          Email
        </Label>
      ]
    }
  },
  kbd: (ui, { variant }) => {
    const Kbd = ui('Kbd')
    return {
      variants: [
        <Kbd key="kbd" {...variant({ Type: 'Default' })}>
          ⌘K
        </Kbd>
      ]
    }
  },
  separator: (ui, { variant }) => {
    const Separator = ui('Separator')
    return {
      variants: [
        <Separator key="separator" className="w-60" {...variant({ Orientation: 'Horizontal' })} />
      ]
    }
  },
  skeleton: (ui, { variant }) => {
    const Skeleton = ui('Skeleton')
    return {
      variants: [<Skeleton key="skeleton" className="h-4 w-60" {...variant({ Type: 'Line' })} />]
    }
  },
  avatar: (ui, { variant }) => {
    const Avatar = ui('Avatar')
    const AvatarFallback = ui('AvatarFallback')
    return {
      variants: AVATAR_SIZES.map((size) => (
        <Avatar key={size} size={size} {...variant({ Size: named(size) })}>
          <AvatarFallback>CN</AvatarFallback>
        </Avatar>
      ))
    }
  },
  alert: (ui, { variant }) => {
    const Alert = ui('Alert')
    const AlertTitle = ui('AlertTitle')
    const AlertDescription = ui('AlertDescription')
    return {
      variants: ALERT_STYLES.map((style) => (
        <Alert key={style} variant={style} className="w-96" {...variant({ Variant: named(style) })}>
          <AlertTitle>Heads up!</AlertTitle>
          <AlertDescription>You can add components to your app.</AlertDescription>
        </Alert>
      ))
    }
  },
  card: (ui, { variant }) => {
    const Card = ui('Card')
    const CardHeader = ui('CardHeader')
    const CardTitle = ui('CardTitle')
    const CardDescription = ui('CardDescription')
    const CardContent = ui('CardContent')
    return {
      variants: [
        <Card key="card" className="w-80" {...variant({ Type: 'Default' })}>
          <CardHeader>
            <CardTitle>Card Title</CardTitle>
            <CardDescription>Card Description</CardDescription>
          </CardHeader>
          <CardContent>
            <p>Card Content</p>
          </CardContent>
        </Card>
      ]
    }
  }
}
