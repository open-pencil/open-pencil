/** A 4 × 4 image with red and blue pixels. */
const TINY_IMAGE =
  'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAEAgMAAADUn3btAAAAIGNIUk0AAHomAACAhAAA+gAAAIDoAAB1MAAA6mAAADqYAAAXcJy6UTwAAAAJUExURf8AAP///wAA/xeLYLcAAAABYktHRAH/Ai3eAAAAB3RJTUUH6wEBFBwnbdnsrgAAABBJREFUCNdjEGNIZQhkcAUAA9MBEkYLAr8AAAAldEVYdGRhdGU6Y3JlYXRlADIwMjctMDEtMDFUMjA6Mjg6MzkrMDA6MDChDTbTAAAAJXRFWHRkYXRlOm1vZGlmeQAyMDI3LTAxLTAxVDIwOjI4OjM5KzAwOjAw0FCObwAAACh0RVh0ZGF0ZTp0aW1lc3RhbXAAMjAyNy0wMS0wMVQyMDoyODozOSswMDowMIdFr7AAAAAASUVORK5CYII='

/** The sheet's frame, its cells, and the layers and turns put in them. */
const SHEET_HELPERS = `
const solid = (r, g, b) => [{ type: 'SOLID', color: { r, g, b } }]
const turned = (angles) => ({
  type: 'FIXED_ORDER', translateZ: 0, rotateX: 0, rotateY: 0, rotateZ: 0, ...angles
})
const root = figma.createFrame()
root.name = '3D sheet'
root.resize(900, 820)
root.fills = solid(1, 1, 1)
root.clipsContent = true
const cell = (name, column, row, perspective = 200, preserve3d = false) => {
  const frame = figma.createFrame()
  frame.name = name
  frame.resize(200, 180)
  root.appendChild(frame)
  frame.x = 20 + column * 220
  frame.y = 20 + row * 200
  frame.fills = solid(0.95, 0.95, 1)
  frame.clipsContent = false
  frame.scene3d = { perspective, preserve3d }
  return frame
}
const rect = (parent, x, y, width, height, fills) => {
  const layer = figma.createRectangle()
  layer.resize(width, height)
  parent.appendChild(layer)
  layer.x = x
  layer.y = y
  layer.fills = fills
  return layer
}`

/**
 * A Plugin API script that draws one frame of 3D cases, each in a cell of its own with a
 * perspective, and gives back the frame. `tests/fixtures/figma-oracles/tilt.png` is the PNG
 * Figma exports from it.
 */
export const TILT_SHEET = `${SHEET_HELPERS}

const turnX = cell('rotate X', 0, 0)
rect(turnX, 40, 40, 120, 100, solid(0.3, 0.3, 1)).transform3d = turned({ rotateX: 50 })

const all = cell('every axis, off centre', 1, 0)
const askew = rect(all, 20, 30, 100, 80, solid(0.9, 0.4, 0))
askew.transform3d = turned({ rotateX: 30, rotateY: 40, rotateZ: 25, translateZ: 30 })

const origins = cell('origins', 2, 0)
const cornered = rect(origins, 60, 50, 100, 80, solid(0, 0.6, 0.3))
cornered.transform3d = turned({ rotateY: 45 })
cornered.transformOrigin = { x: { unit: 'PIXELS', value: 10 }, y: { unit: 'PERCENT', value: 100 } }

const spun = cell('over a 2D turn', 3, 0)
const spin = rect(spun, 40, 90, 120, 80, solid(0.9, 0, 0.5))
spin.rotation = 30
spin.strokes = solid(0, 0, 0)
spin.strokeWeight = 6
spin.transform3d = turned({ rotateY: 50 })

const masked = cell('masked', 0, 1)
rect(masked, 10, 10, 180, 160, solid(0, 0, 0)).isMask = true
rect(masked, 40, 40, 120, 100, solid(0, 0, 1)).transform3d = turned({ rotateY: 50 })

const mask = cell('mask', 1, 1)
const window = rect(mask, 40, 40, 120, 100, solid(0, 0, 0))
window.isMask = true
window.transform3d = turned({ rotateY: 50 })
rect(mask, 0, 0, 200, 180, solid(0, 0, 1))

const pixels = cell('image', 2, 1)
const image = figma.createImage(figma.base64Decode('${TINY_IMAGE}'))
await image.getSizeAsync()
rect(pixels, 40, 30, 120, 120, [
  { type: 'IMAGE', imageHash: image.hash, scaleMode: 'FILL' }
]).transform3d = turned({ rotateY: 50 })

const glass = cell('background blur', 3, 1, 400)
for (let i = 0; i < 9; i++) rect(glass, i * 22, 0, 11, 180, solid(0, 0, 0))
const pane = rect(glass, 40, 30, 120, 120, [
  { type: 'SOLID', color: { r: 1, g: 0.6, b: 0.6 }, opacity: 0.4 }
])
pane.effects = [{ type: 'BACKGROUND_BLUR', radius: 12, visible: true, blurType: 'NORMAL' }]
pane.transform3d = turned({ rotateY: 50 })

const grouped = cell('shadow of a group', 0, 2)
const held = rect(grouped, 40, 40, 110, 90, solid(1, 0.5, 0))
const group = figma.group([held], grouped)
held.transform3d = turned({ rotateY: 55 })
group.effects = [{
  type: 'DROP_SHADOW', color: { r: 0, g: 0, b: 0, a: 0.6 }, offset: { x: 14, y: 14 },
  radius: 6, visible: true, blendMode: 'NORMAL', spread: 0
}]

const backs = cell('hidden backs', 1, 2)
const back = { backfaceVisible: false }
rect(backs, 10, 40, 50, 90, solid(1, 0, 0)).transform3d = { ...turned({ rotateY: 150 }), ...back }
const mirrored = rect(backs, 75, 40, 50, 90, solid(0, 1, 0))
mirrored.relativeTransform = [[-1, 0, 125], [0, 1, 40]]
mirrored.transform3d = { ...turned({ rotateY: 30 }), ...back }
const mirroredBack = rect(backs, 140, 40, 50, 90, solid(0, 0, 1))
mirroredBack.relativeTransform = [[-1, 0, 190], [0, 1, 40]]
mirroredBack.transform3d = { ...turned({ rotateY: 150 }), ...back }

const blurred = cell('layer blur and opacity', 2, 2, 400)
const soft = rect(blurred, 40, 30, 120, 120, solid(0.5, 0, 1))
soft.effects = [{ type: 'LAYER_BLUR', radius: 12, visible: true, blurType: 'NORMAL' }]
soft.opacity = 0.7
soft.transform3d = turned({ rotateY: 60 })

const near = cell('past the viewer', 3, 2, 100)
near.clipsContent = true
rect(near, 40, 30, 120, 120, solid(0, 0.6, 0.6)).transform3d = turned({ rotateY: 80, translateZ: 50 })

const nested = cell('tilted in a tilted card', 0, 3)
const card = figma.createFrame()
card.resize(150, 130)
nested.appendChild(card)
card.x = 25
card.y = 25
card.fills = solid(0.3, 0.3, 0.35)
card.cornerRadius = 30
card.clipsContent = true
card.transform3d = turned({ rotateX: 40 })
card.scene3d = { perspective: 300, preserve3d: false }
rect(card, 40, 50, 120, 100, solid(1, 0.9, 0)).transform3d = turned({ rotateY: 45 })

const cut = cell('boolean', 1, 3)
const body = rect(cut, 40, 40, 120, 100, solid(1, 0, 0))
const bite = rect(cut, 90, 60, 50, 60, solid(0, 1, 0))
const rest = figma.subtract([body, bite], cut)
rest.fills = solid(0, 0.5, 0)
bite.transform3d = turned({ rotateY: 60 })
rest.transform3d = turned({ rotateY: 50 })

const plain = cell('no perspective from an inner frame', 2, 3)
const inner = figma.createFrame()
inner.resize(180, 160)
plain.appendChild(inner)
inner.x = 10
inner.y = 10
inner.fills = []
rect(inner, 30, 30, 120, 100, solid(0.3, 0.3, 1)).transform3d = turned({ rotateY: 50 })

const shaded = cell('own shadow and gradient', 3, 3, 300)
const raised = rect(shaded, 40, 40, 110, 90, [{
  type: 'GRADIENT_LINEAR', gradientTransform: [[1, 0, 0], [0, 1, 0]],
  gradientStops: [
    { position: 0, color: { r: 1, g: 0.2, b: 0.2, a: 1 } },
    { position: 1, color: { r: 0.2, g: 0.2, b: 1, a: 1 } }
  ]
}])
raised.cornerRadius = 20
raised.effects = [{
  type: 'DROP_SHADOW', color: { r: 0, g: 0, b: 0, a: 0.6 }, offset: { x: 14, y: 14 },
  radius: 8, visible: true, blendMode: 'NORMAL', spread: 0
}]
raised.transform3d = turned({ rotateY: 50 })
return root`

/**
 * A sheet of layers that share a 3D space, as `TILT_SHEET` is of tilted ones; Figma's PNG of it is
 * `tests/fixtures/figma-oracles/space.png`.
 */
export const SPACE_SHEET = `${SHEET_HELPERS}
root.name = '3D space sheet'
root.resize(900, 1620)
const space = (name, column, row, perspective = 400) => cell(name, column, row, perspective, true)
const RED = solid(0.9, 0.2, 0.2)
const BLUE = solid(0.2, 0.3, 0.9)
const GREEN = solid(0.1, 0.7, 0.3)
const frameIn = (parent, x, y, width, height, fills) => {
  const layer = figma.createFrame()
  layer.resize(width, height)
  parent.appendChild(layer)
  layer.x = x
  layer.y = y
  layer.fills = fills
  layer.clipsContent = false
  return layer
}
const shadow = {
  type: 'DROP_SHADOW', color: { r: 0, g: 0, b: 0, a: 0.6 }, offset: { x: 12, y: 12 },
  radius: 6, visible: true, blendMode: 'NORMAL', spread: 0
}

const order = space('nearer first', 0, 0)
rect(order, 30, 30, 90, 80, RED).transform3d = turned({ translateZ: 60 })
rect(order, 80, 70, 90, 80, BLUE).transform3d = turned({ translateZ: 20 })

const crossing = space('crossing', 1, 0)
rect(crossing, 40, 40, 120, 100, RED).transform3d = turned({ rotateY: 40, translateZ: 60 })
rect(crossing, 40, 50, 120, 80, BLUE).transform3d = turned({ rotateY: -40, translateZ: 60 })

const behind = space('half behind its container', 2, 0)
rect(behind, 40, 40, 120, 100, RED).transform3d = turned({ rotateY: 50 })

const ignored = space('container looks', 3, 0)
ignored.opacity = 0.5
ignored.clipsContent = true
ignored.cornerRadius = 30
ignored.effects = [shadow]
rect(ignored, -10, 40, 120, 100, RED).transform3d = turned({ rotateY: 30, translateZ: 40 })

const flat = space('flat layer across a tilted one', 0, 1)
rect(flat, 40, 40, 120, 100, RED).transform3d = turned({ rotateY: 50 })
rect(flat, 20, 70, 160, 40, GREEN)

const nest = space('space in a space', 1, 1)
const arm = frameIn(nest, 40, 40, 120, 100, BLUE)
arm.transform3d = turned({ rotateY: 50, translateZ: 60 })
arm.scene3d = { perspective: -1, preserve3d: true }
rect(arm, 20, 20, 80, 60, GREEN).transform3d = turned({ rotateY: -50 })
rect(nest, 20, 75, 160, 30, RED).transform3d = turned({ translateZ: 60 })

const closed = space('flattened card in a space', 2, 1)
const sheet = frameIn(closed, 40, 40, 120, 100, BLUE)
sheet.transform3d = turned({ rotateY: 50, translateZ: 60 })
rect(sheet, 20, 20, 80, 60, GREEN).transform3d = turned({ rotateY: -50 })
rect(closed, 20, 75, 160, 30, RED).transform3d = turned({ translateZ: 60 })

const clear = space('see-through layers crossing', 3, 1)
for (const [at, color] of [{ r: 1, g: 0, b: 0 }, { r: 0, g: 1, b: 0 }, { r: 0, g: 0, b: 1 }].entries()) {
  rect(clear, 40, 40, 120, 100, [{ type: 'SOLID', color, opacity: 0.5 }]).transform3d =
    turned({ rotateY: at * 60 + 10, translateZ: 70 })
}

const shaded = space('shadows crossing', 0, 2)
const first = rect(shaded, 40, 30, 110, 90, RED)
first.effects = [shadow]
first.transform3d = turned({ rotateY: 30, translateZ: 60 })
const second = rect(shaded, 40, 50, 110, 90, BLUE)
second.effects = [shadow]
second.transform3d = turned({ rotateY: -30, translateZ: 60 })

const cube = space('cube', 1, 2)
const box = frameIn(cube, 60, 50, 80, 80, [])
box.transform3d = turned({ rotateX: -25, rotateY: 35, translateZ: 80 })
box.scene3d = { perspective: -1, preserve3d: true }
const faces = [[0, 0], [0, 90], [0, 180], [0, 270], [90, 0], [-90, 0]]
for (const [at, [x, y]] of faces.entries()) {
  const face = rect(box, 0, 0, 80, 80, solid(0.2 + at * 0.13, 0.4, 0.9 - at * 0.13))
  face.transform3d = { ...turned({ rotateX: x, rotateY: y }), translateZ: 0 }
  face.transformOrigin = { x: { unit: 'PERCENT', value: 50 }, y: { unit: 'PERCENT', value: 50 } }
}

const grouped = space('group in a space', 2, 2)
const left = rect(grouped, 40, 40, 120, 60, RED)
const right = rect(grouped, 40, 70, 120, 60, BLUE)
const pair = figma.group([left, right], grouped)
left.transform3d = turned({ rotateY: 50, translateZ: 30 })
pair.transform3d = turned({ translateZ: 50 })

const masked = space('mask in a space', 3, 2)
rect(masked, 60, 30, 90, 120, solid(0, 0, 0)).isMask = true
rect(masked, 40, 40, 120, 60, RED).transform3d = turned({ rotateY: 50, translateZ: 30 })
rect(masked, 40, 80, 120, 60, BLUE)

const faint = space('see-through space in a space', 0, 3)
const veil = frameIn(faint, 40, 40, 120, 100, BLUE)
veil.opacity = 0.5
veil.clipsContent = true
veil.transform3d = turned({ rotateY: 40, translateZ: 60 })
veil.scene3d = { perspective: -1, preserve3d: true }
rect(veil, 50, 20, 100, 60, GREEN).transform3d = turned({ rotateY: -40 })

const level = space('no perspective', 1, 3, -1)
level.strokes = solid(0, 0, 0)
level.strokeWeight = 8
rect(level, -20, 40, 140, 100, RED).transform3d = turned({ rotateY: 50 })

const blended = space('blended layers', 2, 3)
rect(blended, 40, 40, 90, 80, solid(1, 0.8, 0)).transform3d = turned({ translateZ: 20 })
const ink = rect(blended, 70, 60, 90, 80, solid(0, 0.8, 1))
ink.blendMode = 'MULTIPLY'
ink.transform3d = turned({ rotateY: 30, translateZ: 50 })

const tie = space('level layers', 3, 3)
rect(tie, 30, 30, 90, 80, RED).transform3d = turned({ rotateZ: 20 })
rect(tie, 80, 60, 90, 80, BLUE)
rect(tie, 60, 90, 90, 60, GREEN).transform3d = turned({ rotateZ: -20 })

const joined = { perspective: -1, preserve3d: true }
const corner = (box, size) => {
  rect(box, 0, 0, size, size, RED).transform3d = turned({ translateZ: size / 2 })
  const side = rect(box, 0, 0, size, size, GREEN)
  side.transform3d = turned({ rotateY: 90 })
  side.transformOrigin = { x: { unit: 'PERCENT', value: 50 }, y: { unit: 'PERCENT', value: 50 } }
  rect(box, 0, size / 4, size, size / 2, BLUE).transform3d = turned({ rotateX: 90 })
}

const outside = cell('space in a plain scene', 0, 4, 300)
const solo = frameIn(outside, 60, 50, 80, 80, solid(0.8, 0.8, 0.4))
solo.transform3d = turned({ rotateX: -25, rotateY: 35 })
solo.scene3d = joined
corner(solo, 80)

const resting = space('resting space in a space', 1, 4)
const rest = frameIn(resting, 40, 30, 120, 120, solid(0.8, 0.8, 0.4))
rest.scene3d = joined
rect(rest, 10, 20, 100, 80, RED).transform3d = turned({ rotateY: 40, translateZ: 30 })
rect(resting, 30, 70, 140, 40, BLUE).transform3d = turned({ translateZ: 30 })

const zoomed = space('perspective in a space', 2, 4)
const lens = frameIn(zoomed, 40, 30, 120, 120, solid(0.8, 0.8, 0.4))
lens.transform3d = turned({ rotateY: 20, translateZ: 20 })
lens.scene3d = { perspective: 150, preserve3d: true }
rect(lens, 10, 20, 100, 80, RED).transform3d = turned({ rotateY: 40, translateZ: 20 })

const off = space('space turned off', 3, 4)
off.scene3d = { perspective: 200, preserve3d: true, visible: false }
rect(off, 40, 40, 120, 60, RED).transform3d = turned({ rotateY: 50, translateZ: 60 })
rect(off, 60, 70, 120, 60, BLUE).transform3d = turned({ rotateY: -50 })

const edge = space('edge-on space', 0, 5)
const post = frameIn(edge, 60, 50, 80, 80, solid(0.8, 0.8, 0.4))
post.transform3d = turned({ rotateY: 90, translateZ: 60 })
post.scene3d = joined
rect(post, 0, 0, 80, 80, RED).transform3d = turned({ rotateY: -60 })

const turnedAway = space('space with a hidden back', 1, 5)
const reverse = frameIn(turnedAway, 50, 40, 100, 100, solid(0.8, 0.8, 0.4))
reverse.transform3d = { ...turned({ rotateY: 150, translateZ: 60 }), backfaceVisible: false }
reverse.scene3d = joined
rect(reverse, 20, 20, 60, 60, RED).transform3d = turned({ translateZ: 10 })
rect(reverse, 0, 40, 100, 20, BLUE)

const frosted = space('background blur in a space', 2, 5)
for (let i = 0; i < 9; i++) {
  rect(frosted, i * 22, 0, 11, 180, solid(0, 0, 0)).transform3d = turned({ translateZ: 10 })
}
const glass = rect(frosted, 40, 30, 120, 120, [
  { type: 'SOLID', color: { r: 1, g: 0.6, b: 0.6 }, opacity: 0.4 }
])
glass.effects = [{ type: 'BACKGROUND_BLUR', radius: 12, visible: true, blurType: 'NORMAL' }]
glass.transform3d = turned({ rotateY: 40, translateZ: 30 })

const loose = space('tilted layer in a plain group', 3, 5)
const inGroup = rect(loose, 30, 30, 120, 70, RED)
const plainGroup = figma.group([inGroup], loose)
inGroup.transform3d = turned({ rotateY: 50, translateZ: 60 })
const even = rect(loose, 60, 70, 90, 70, GREEN)
even.transform3d = turned({})
const later = rect(loose, 90, 50, 90, 50, BLUE)
later.transform3d = turned({})

const diagonal = space('crossing at an angle', 0, 6)
rect(diagonal, 40, 40, 120, 100, RED).transform3d =
  turned({ rotateX: 30, rotateY: 40, translateZ: 70 })
rect(diagonal, 40, 40, 120, 100, BLUE).transform3d =
  turned({ rotateX: -35, rotateY: -20, translateZ: 70 })

const pierced = space('see-through layer with a small one across it', 1, 6)
rect(pierced, 40, 80, 120, 20, RED).transform3d =
  turned({ rotateX: 30, rotateY: 40, translateZ: 70 })
rect(pierced, 40, 30, 120, 120, [
  { type: 'SOLID', color: { r: 0, g: 0, b: 1 }, opacity: 0.5 }
]).transform3d = turned({ rotateX: -35, rotateY: -20, translateZ: 70 })

const still = space('looks of a space with nothing tilted', 2, 6)
still.opacity = 0.5
still.clipsContent = true
still.effects = [shadow]
rect(still, 120, 60, 100, 60, RED)

const framed = cell('space clipped by a plain frame', 3, 6, 300)
framed.clipsContent = true
const wide = frameIn(framed, 30, 40, 200, 100, BLUE)
wide.transform3d = turned({ rotateX: 30 })
wide.scene3d = joined
rect(wide, 20, 20, 160, 60, RED).transform3d = turned({ rotateX: -60 })

const unturnedFace = { ...turned({}), backfaceVisible: false }
const flip = (name, column, rotateY, preserve3d = true) => {
  const card = frameIn(cell(name, column, 7, 400), 40, 40, 120, 100, [])
  card.transform3d = turned({ rotateY })
  card.scene3d = { perspective: -1, preserve3d }
  return card
}
const front = flip('front of a card', 0, 30)
rect(front, 0, 0, 120, 100, RED).transform3d = unturnedFace
rect(front, 0, 0, 120, 100, BLUE).transform3d = { ...unturnedFace, rotateY: 180 }
const backOf = flip('back of a card', 1, 150)
rect(backOf, 0, 0, 120, 100, RED).transform3d = { ...unturnedFace }
rect(backOf, 20, 20, 60, 60, BLUE).transform3d = { ...unturnedFace, rotateY: 180 }
rect(flip('flat card turned away', 2, 150, false), 0, 0, 120, 100, RED).transform3d = unturnedFace
return root`
