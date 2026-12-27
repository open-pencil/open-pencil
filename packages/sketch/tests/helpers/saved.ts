import {
  artboard,
  color,
  fill,
  font,
  frame,
  gradient,
  rectangle,
  sketchArchive,
  sharedStyle,
  style,
  swatch,
  symbolInstance,
  symbolMaster,
  text,
  textStyle
} from '@open-pencil/test-support/sketch/archive'

/**
 * The document `tests/fixtures/saved.sketch` was saved from: one of each thing the reader reads,
 * written in file format 146. Sketch re-saved it as the fixture, which `tests/fixtures/README.md`
 * says how to repeat.
 */
export function savedSource(): Uint8Array {
  const brand = color(0, 0.4, 1)
  const card = style({ fills: [fill({ color: color(0.95, 0.95, 0.97) })] })
  const title = font('Helvetica-Bold', 20, {
    MSAttributedStringColorAttribute: color(0.1, 0.1, 0.1)
  })
  return sketchArchive(
    [
      symbolMaster(
        'button',
        [
          rectangle({
            name: 'Background',
            do_objectID: 'button-background',
            frame: frame(0, 0, 120, 40),
            fixedRadius: 8,
            style: style({ fills: [fill({ color: { ...brand, swatchID: 'brand' } })] })
          }),
          text(
            'Button',
            font('Helvetica', 14, { MSAttributedStringColorAttribute: color(1, 1, 1) }),
            {
              name: 'Label',
              do_objectID: 'button-label',
              frame: frame(10, 10, 100, 20)
            }
          )
        ],
        {
          name: 'Button',
          do_objectID: 'button',
          frame: frame(0, 0, 120, 40),
          hasBackgroundColor: true
        }
      ),
      artboard(
        [
          rectangle({
            name: 'Card',
            frame: frame(20, 20, 260, 160),
            sharedStyleID: 'card',
            style: card
          }),
          rectangle({
            name: 'Glow',
            frame: frame(20, 200, 260, 40),
            style: style({
              fills: [fill({ fillType: 1, gradient: gradient(0, '{0, 0.5}', '{1, 0.5}') })]
            })
          }),
          text(
            'Hello Sketch',
            [
              { location: 0, length: 6, attributes: title },
              {
                location: 6,
                length: 6,
                attributes: font('Helvetica-Bold', 20, {
                  MSAttributedStringColorAttribute: { ...brand, swatchID: 'brand' }
                })
              }
            ],
            { name: 'Title', sharedStyleID: 'title', frame: frame(40, 40, 220, 30) }
          ),
          symbolInstance(
            'button',
            {
              'button-label_stringValue': 'Buy',
              'button-background_color:fill-0': color(0, 0.6, 0.3)
            },
            { name: 'Buy', frame: frame(40, 120, 120, 40) }
          )
        ],
        {
          name: 'Screen',
          frame: frame(200, 0, 300, 260),
          hasBackgroundColor: true,
          backgroundColor: color(1, 1, 1)
        }
      )
    ],
    {
      layerStyles: [sharedStyle('card', 'Surfaces/Card', card)],
      textStyles: [sharedStyle('title', 'Title', style({ textStyle: textStyle(title) }))],
      swatches: [swatch('brand', 'Brand', brand)]
    }
  )
}
