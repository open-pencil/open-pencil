import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import { motionDriver } from '#tests/helpers/canvas/motion/driver'
import { waitForSettledScene } from '#tests/helpers/canvas/page-scene'

const editor = useEditorSetup('/?test&no-chrome')
const motion = motionDriver(() => editor.page)
let frame: string | undefined

test.afterEach(() => motion.close(frame ? { frame, card: '', dot: '' } : undefined))

const fixed = (k: unknown) => ({ a: 0, k })
const square = [
  [-20, -20],
  [20, -20],
  [20, 20],
  [-20, 20]
]
const left = [
  [-20, -20],
  [0, -20],
  [0, 20],
  [-20, 20]
]
const straight = [
  [0, 0],
  [0, 0],
  [0, 0],
  [0, 0]
]

/** A blue square that a mask, which the import leaves out, shows the left half of. */
const MASKED = {
  v: '5.7.0',
  fr: 60,
  ip: 0,
  op: 60,
  w: 160,
  h: 120,
  assets: [],
  layers: [
    {
      ty: 4,
      ind: 1,
      ip: 0,
      op: 60,
      st: 0,
      nm: 'Box',
      ks: {
        a: fixed([0, 0]),
        p: fixed([80, 60]),
        s: fixed([100, 100]),
        r: fixed(0),
        o: fixed(100)
      },
      hasMask: true,
      masksProperties: [
        {
          mode: 'a',
          inv: false,
          o: fixed(100),
          pt: fixed({ c: true, v: left, i: straight, o: straight })
        }
      ],
      shapes: [
        {
          ty: 'gr',
          it: [
            { ty: 'sh', ks: fixed({ c: true, v: square, i: straight, o: straight }) },
            { ty: 'fl', c: fixed([0.2, 0.3, 0.9]), o: fixed(100), r: 1 },
            {
              ty: 'tr',
              a: fixed([0, 0]),
              p: fixed([0, 0]),
              s: fixed([100, 100]),
              r: fixed(0),
              o: fixed(100)
            }
          ]
        }
      ]
    }
  ]
}

test('a Lottie frame draws as its file until a layer is edited, then as its layers', async () => {
  frame = await motion.placeLottie(MASKED, 'masked.json')
  const drawn = async () => {
    await waitForSettledScene(editor.page)
    editor.canvas.assertNoErrors()
    return editor.canvas.screenshotCanvasRegion(400, 300)
  }
  // The file's mask shows half the square.
  expect(await drawn()).toMatchSnapshot('lottie-frame-as-file.png')
  // Edited, the frame draws its layers, which leave the mask out.
  await motion.fadeFirstLayer(frame, 0.999)
  expect(await drawn()).toMatchSnapshot('lottie-frame-as-layers.png')
})
