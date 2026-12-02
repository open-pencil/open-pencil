/** @jsxImportSource react */
/**
 * shadcn/ui's controls as sets of their variants, in every interaction state, each built on a
 * Radix root marked with the behaviour it binds, and the groups and disclosures that hold them.
 */
import type { KitMarks, KitState } from '#kits/kit'

import { BUTTON_SIZES, BUTTON_STYLES, named, OFF_ON, STATES, TOGGLE_STYLES } from '../variants'
import { type DrawSet, checked, rowsOf } from './drawing'

export const CONTROL_SETS: Record<string, DrawSet> = {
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
  'toggle-group': (ui, { variant, instance, text }) => {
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
                <span {...text('Label')}>Item</span>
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
                <span {...text('Label')}>{option}</span>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        ]
      }
    ]
  },
  accordion: (ui, { variant, instance, text }) => {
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
                <AccordionTrigger>
                  <span {...text('Question')}>{questions[0][0]}</span>
                </AccordionTrigger>
                <AccordionContent>
                  {/* A block of its own, as the answer is the content's text layer alone. */}
                  <p {...text('Answer')}>{questions[0][1]}</p>
                </AccordionContent>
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
                <AccordionTrigger>
                  <span {...text('Question')}>{question}</span>
                </AccordionTrigger>
                <AccordionContent>
                  <p {...text('Answer')}>{answer}</p>
                </AccordionContent>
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
  collapsible: (ui, { variant }) => {
    const Collapsible = ui('Collapsible')
    const CollapsibleTrigger = ui('CollapsibleTrigger')
    const CollapsibleContent = ui('CollapsibleContent')
    const row = 'rounded-md border px-4 py-2 font-mono text-sm'
    const open = { values: { open: { property: 'Open', on: 'On', off: 'Off' } } }
    return {
      variants: OFF_ON.map((value) => (
        <Collapsible
          key={value}
          defaultOpen={value === 'On'}
          className="flex w-80 flex-col gap-2"
          {...variant({ Open: value }, { behaviour: open })}
        >
          <CollapsibleTrigger className="flex items-center justify-between rounded-md px-4 py-2 text-sm font-semibold">
            @peduarte starred 3 repositories
          </CollapsibleTrigger>
          <div className={row}>@radix-ui/primitives</div>
          <CollapsibleContent className="flex flex-col gap-2">
            <div className={row}>@radix-ui/colors</div>
            <div className={row}>@stitches/react</div>
          </CollapsibleContent>
        </Collapsible>
      ))
    }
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
              {...variant(
                { Variant: named(style), Size: named(size), State: state },
                // A button shows hover, press, and focus as its State variants do.
                { state, behaviour: { states: 'State' }, element: 'Button.Root' }
              )}
            >
              Button
            </Button>
          ))
        )
      )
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
  input: (ui, marks) => {
    const Input = ui('Input')
    return {
      rows: OFF_ON.map((filled) => `Filled ${filled}`),
      cell: { width: 248, height: 48 },
      variants: OFF_ON.flatMap((filled) =>
        STATES.map((state) => (
          <Input
            key={`${filled}${state}`}
            placeholder="Email"
            // Written as the markup's value, which a drawn field shows; a page never edits it.
            {...(filled === 'On' ? { value: 'Email', readOnly: true } : {})}
            className="w-60"
            {...field(marks, 'TextField', filled, state)}
          />
        ))
      )
    }
  },
  textarea: (ui, marks) => {
    const Textarea = ui('Textarea')
    return {
      rows: OFF_ON.map((filled) => `Filled ${filled}`),
      cell: { width: 248, height: 96 },
      variants: OFF_ON.flatMap((filled) =>
        STATES.map((state) => (
          <Textarea
            key={`${filled}${state}`}
            placeholder="Type your message here."
            {...(filled === 'On' ? { value: 'Type your message here.', readOnly: true } : {})}
            className="w-60"
            {...field(marks, 'Textarea', filled, state)}
          />
        ))
      )
    }
  }
}

/**
 * A text field's marks: the field behaviour, its text a Value property that takes typing, and its
 * Filled variants: one text, drawn as the empty field's placeholder in the Off one and as typed
 * in the On one, as a set's variants share their text properties.
 */
function field(
  { variant, text }: KitMarks,
  namespace: 'TextField' | 'Textarea',
  filled: (typeof OFF_ON)[number],
  state: KitState
) {
  return {
    ...variant(
      { Filled: filled, State: state },
      {
        state,
        element: `${namespace}.Root`,
        behaviour: {
          values: { value: 'Value', filled: { property: 'Filled', on: 'On', off: 'Off' } },
          states: 'State'
        }
      }
    ),
    ...text('Value')
  }
}
