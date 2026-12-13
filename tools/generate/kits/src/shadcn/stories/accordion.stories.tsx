/** @jsxImportSource react */
import { type Args, binary, ui } from './support'

const Accordion = ui('accordion', 'Accordion')
const AccordionItem = ui('accordion', 'AccordionItem')
const AccordionTrigger = ui('accordion', 'AccordionTrigger')
const AccordionContent = ui('accordion', 'AccordionContent')

const QUESTIONS = [
  ['Is it accessible?', 'Yes. It adheres to the WAI-ARIA design pattern.'],
  ['Is it styled?', 'Yes. It comes with default styles that match the other components.'],
  ['Is it animated?', "Yes. It's animated by default, but you can disable it if you prefer."]
]

const TEXT = {
  Question: '[data-slot=accordion-trigger] > span',
  // A block of its own, as the answer is the content's text layer alone.
  Answer: '[data-slot=accordion-content] p'
}
const OPEN = { attribute: 'data-state', values: { open: 'On', closed: 'Off' } }

export default { title: 'shadcn/Accordion', args: { border: false, open: false } }

/**
 * An item closed and open, with and without the border every item but the last has below it: an
 * item is opened by the accordion it is in, so each variant has one of its own that draws no box.
 */
export const Item = {
  parameters: {
    openpencil: {
      set: 'Accordion Item',
      variants: { border: 'Border', open: 'Open' },
      behaviour: binary('Open', 'open', false),
      reka: 'Accordion.Item',
      root: '[data-slot=accordion-item]',
      text: TEXT
    }
  },
  render: (args: Args) => (
    <Accordion
      type="single"
      collapsible
      className="contents"
      defaultValue={args.open ? 'item' : undefined}
    >
      <AccordionItem value="item" className={args.border ? 'w-80 border-b' : 'w-80'}>
        <AccordionTrigger>
          <span>{QUESTIONS[0][0]}</span>
        </AccordionTrigger>
        <AccordionContent>
          <p>{QUESTIONS[0][1]}</p>
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  )
}

/** An accordion of items, each an instance of the item set, opened as the accordion opens it. */
export const Group = {
  parameters: {
    openpencil: {
      behaviour: {},
      reka: 'Accordion',
      text: TEXT,
      instances: [
        {
          selector: '[data-slot=accordion-item]:not(:last-child)',
          of: 'Accordion Item',
          variant: { Border: 'On', Open: OPEN }
        },
        {
          selector: '[data-slot=accordion-item]:last-child',
          of: 'Accordion Item',
          variant: { Border: 'Off', Open: OPEN }
        }
      ]
    }
  },
  render: () => (
    <Accordion type="single" collapsible defaultValue={QUESTIONS[0][0]} className="w-80">
      {QUESTIONS.map(([question, answer]) => (
        <AccordionItem key={question} value={question}>
          <AccordionTrigger>
            <span>{question}</span>
          </AccordionTrigger>
          <AccordionContent>
            <p>{answer}</p>
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  )
}
