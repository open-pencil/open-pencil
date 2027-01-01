/** A 4 × 4 image with red and blue pixels. */
const TINY_IMAGE =
  'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAEAgMAAADUn3btAAAAIGNIUk0AAHomAACAhAAA+gAAAIDoAAB1MAAA6mAAADqYAAAXcJy6UTwAAAAJUExURf8AAP///wAA/xeLYLcAAAABYktHRAH/Ai3eAAAAB3RJTUUH6wEBFBwnbdnsrgAAABBJREFUCNdjEGNIZQhkcAUAA9MBEkYLAr8AAAAldEVYdGRhdGU6Y3JlYXRlADIwMjctMDEtMDFUMjA6Mjg6MzkrMDA6MDChDTbTAAAAJXRFWHRkYXRlOm1vZGlmeQAyMDI3LTAxLTAxVDIwOjI4OjM5KzAwOjAw0FCObwAAACh0RVh0ZGF0ZTp0aW1lc3RhbXAAMjAyNy0wMS0wMVQyMDoyODozOSswMDowMIdFr7AAAAAASUVORK5CYII='

/**
 * A Plugin API script that draws one frame of 3D cases, each in a cell of its own with a
 * perspective, and gives back the frame. `tests/fixtures/figma-oracles/tilt.png` is the PNG
 * Figma exports from it.
 */
export const TILT_SHEET = `
const solid = (r, g, b) => [{ type: 'SOLID', color: { r, g, b } }]
const turned = (angles) => ({
  type: 'FIXED_ORDER', translateZ: 0, rotateX: 0, rotateY: 0, rotateZ: 0, ...angles
})
const root = figma.createFrame()
root.name = '3D sheet'
root.resize(900, 820)
root.fills = solid(1, 1, 1)
root.clipsContent = true
const cell = (name, column, row, perspective = 200) => {
  const frame = figma.createFrame()
  frame.name = name
  frame.resize(200, 180)
  root.appendChild(frame)
  frame.x = 20 + column * 220
  frame.y = 20 + row * 200
  frame.fills = solid(0.95, 0.95, 1)
  frame.clipsContent = false
  frame.scene3d = { perspective, preserve3d: false }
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
}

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
