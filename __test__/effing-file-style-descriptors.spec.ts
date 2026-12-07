// A static face registered with no descriptors declares its file's own
// weight, style and stretch (skia-c/skia_c.cpp FileStyleDescriptors), so a
// family registered one file per style without descriptors draws each style
// in its own face, as the same calls with each file's { weight, style } do.
// Upstream makes such a call `auto` (normal), and the newest face drew every
// style.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import test from 'ava'

import { createCanvas, GlobalFonts } from '../index'

const __dirname = dirname(fileURLToPath(import.meta.url))
const path = (name: string) => join(__dirname, 'fonts', name)

const FACES = [
  { file: 'RMStatic-Regular.ttf', weight: 400, style: 'normal' },
  { file: 'RMStatic-Bold.ttf', weight: 700, style: 'normal' },
  { file: 'RMStatic-Italic.ttf', weight: 400, style: 'italic' },
  { file: 'RMStatic-BoldItalic.ttf', weight: 700, style: 'italic' },
] as const

const STYLES = ['', 'bold ', 'italic ', 'italic bold ']

for (const { file, weight, style } of FACES) {
  GlobalFonts.register(readFileSync(path(file)), 'FSD Declared', { weight, style })
  GlobalFonts.register(readFileSync(path(file)), 'FSD Buffer')
  GlobalFonts.registerFromPath(path(file), 'FSD Path')
}
// The bold italic face declared as a regular one: what `auto` draws.
GlobalFonts.register(readFileSync(path('RMStatic-BoldItalic.ttf')), 'FSD Declared BI', {
  weight: 400,
  style: 'normal',
})
// The newest face last in upstream's order: the regular one.
for (const { file } of [...FACES].reverse()) {
  GlobalFonts.register(readFileSync(path(file)), 'FSD Reversed')
}

function draw(font: string) {
  const ctx = createCanvas(320, 60).getContext('2d')
  ctx.font = font
  ctx.fillText('Hamburgefonts', 10, 42)
  return Buffer.from(ctx.getImageData(0, 0, 320, 60).data)
}

for (const family of ['FSD Buffer', 'FSD Path', 'FSD Reversed']) {
  test(`${family}: each style draws its own face, as declared`, (t) => {
    const drawn = STYLES.map((style) => draw(`${style}32px "${family}"`))
    for (const [i, style] of STYLES.entries()) {
      t.deepEqual(drawn[i], draw(`${style}32px "FSD Declared"`), `${style || 'regular'}`)
    }
    // Four different faces, none synthesized from another.
    t.is(new Set(drawn.map((pixels) => pixels.toString('base64'))).size, 4)
  })
}

test('a face registered again with no descriptors is the same FontFace', (t) => {
  const before = draw('bold 32px "FSD Buffer"')
  GlobalFonts.register(readFileSync(path('RMStatic-Bold.ttf')), 'FSD Buffer')
  t.deepEqual(draw('bold 32px "FSD Buffer"'), before)
  t.deepEqual(draw('32px "FSD Buffer"'), draw('32px "FSD Declared"'))
})

test('a style the family lacks is synthesized from the nearest face', (t) => {
  GlobalFonts.register(readFileSync(path('RMStatic-Regular.ttf')), 'FSD Regular Only')
  GlobalFonts.register(readFileSync(path('RMStatic-Regular.ttf')), 'FSD Regular Only Declared', {
    weight: 400,
    style: 'normal',
  })
  const bold = draw('bold 32px "FSD Regular Only"')
  t.deepEqual(bold, draw('bold 32px "FSD Regular Only Declared"'))
  t.notDeepEqual(bold, draw('32px "FSD Regular Only"'))
})

test('descriptors that are all `auto` stay `auto`: the newest face draws every style', (t) => {
  for (const { file } of FACES) {
    GlobalFonts.register(readFileSync(path(file)), 'FSD Auto', { weight: 'auto', style: 'auto', stretch: 'auto' })
  }
  // The bold italic face, registered last, draws the regular style too.
  t.deepEqual(draw('32px "FSD Auto"'), draw('32px "FSD Declared BI"'))
})

test("the call without descriptors and the same call with the file's { weight, style } are one FontFace", (t) => {
  for (const { file, weight, style } of FACES) {
    const bare = GlobalFonts.register(readFileSync(path(file)), 'FSD Same')
    const declared = GlobalFonts.register(readFileSync(path(file)), 'FSD Same', { weight, style })
    t.is(declared?.typefaceId, bare?.typefaceId, file)
    const barePath = GlobalFonts.registerFromPath(path(file), 'FSD Same Path')
    const declaredPath = GlobalFonts.registerFromPath(path(file), 'FSD Same Path', { weight, style })
    t.is(declaredPath?.typefaceId, barePath?.typefaceId, file)
  }
  const styles = GlobalFonts.families.find(({ family }) => family === 'FSD Same')?.styles ?? []
  t.is(styles.length, 4)
})

// A font collection of one face (`ttcf` header, offsets moved past it).
function oneFaceCollection(ttf: Buffer) {
  const header = Buffer.alloc(16)
  header.write('ttcf', 0, 'latin1')
  header.writeUInt32BE(0x00010000, 4)
  header.writeUInt32BE(1, 8)
  header.writeUInt32BE(16, 12)
  const font = Buffer.from(ttf)
  for (let i = 0; i < font.readUInt16BE(4); i++) {
    const at = 12 + i * 16 + 8
    font.writeUInt32BE(font.readUInt32BE(at) + 16, at)
  }
  return Buffer.concat([header, font])
}

test('a one-face collection from a path keeps its key when registered again', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'effing-fsd-ttc-'))
  t.teardown(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'one.ttc')
  writeFileSync(file, oneFaceCollection(readFileSync(path('RMStatic-Bold.ttf'))))
  const keys = [1, 2, 3].map(() => GlobalFonts.registerFromPath(file, 'FSD One')?.typefaceId)
  t.truthy(keys[0])
  t.deepEqual(keys, [keys[0], keys[0], keys[0]])
  t.is(GlobalFonts.families.find(({ family }) => family === 'FSD One')?.styles.length, 1)
})

test('null declares the file style, {} declares normal', (t) => {
  const regular = readFileSync(path('RMStatic-Regular.ttf'))
  const bold = readFileSync(path('RMStatic-Bold.ttf'))
  const bare = GlobalFonts.register(bold, 'FSD Null')
  t.is(GlobalFonts.register(bold, 'FSD Null', null)?.typefaceId, bare?.typefaceId)
  const barePath = GlobalFonts.registerFromPath(path('RMStatic-Bold.ttf'), 'FSD Null Path')
  t.is(GlobalFonts.registerFromPath(path('RMStatic-Bold.ttf'), 'FSD Null Path', null)?.typefaceId, barePath?.typefaceId)
  // Both declared normal (400): the newest, Regular, draws the bold request.
  GlobalFonts.register(bold, 'FSD Empty', {})
  GlobalFonts.register(regular, 'FSD Empty', {})
  GlobalFonts.register(regular, 'FSD Empty Ref', { weight: 400, style: 'normal' })
  t.deepEqual(draw('bold 32px "FSD Empty"'), draw('bold 32px "FSD Empty Ref"'))
})
