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

import { Paragraph, fillParagraph } from '../extensions'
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

test('a one-face collection declares its face style as a single file does', (t) => {
  GlobalFonts.register(oneFaceCollection(readFileSync(path('RMStatic-Bold.ttf'))), 'FSD One Face')
  GlobalFonts.register(readFileSync(path('RMStatic-Regular.ttf')), 'FSD One Face')
  t.deepEqual(draw('bold 32px "FSD One Face"'), draw('bold 32px "FSD Declared"'))
  t.deepEqual(draw('32px "FSD One Face"'), draw('32px "FSD Declared"'))
})

test('a collection whose later face does not load is a single face, with one key', (t) => {
  // A second face offset past the end of the file.
  const header = Buffer.alloc(20)
  header.write('ttcf', 0, 'latin1')
  header.writeUInt32BE(0x00010000, 4)
  header.writeUInt32BE(2, 8)
  header.writeUInt32BE(20, 12)
  header.writeUInt32BE(0x7fffffff, 16)
  const font = Buffer.from(readFileSync(path('RMStatic-Bold.ttf')))
  for (let i = 0; i < font.readUInt16BE(4); i++) {
    const at = 12 + i * 16 + 8
    font.writeUInt32BE(font.readUInt32BE(at) + 20, at)
  }
  const broken = Buffer.concat([header, font])
  const dir = mkdtempSync(join(tmpdir(), 'effing-fsd-broken-'))
  t.teardown(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'broken.ttc')
  writeFileSync(file, broken)
  const keys = [1, 2].map(() => GlobalFonts.registerFromPath(file, 'FSD Broken')?.typefaceId)
  t.truthy(keys[0])
  t.is(keys[1], keys[0])
  GlobalFonts.register(readFileSync(path('RMStatic-Regular.ttf')), 'FSD Broken')
  t.deepEqual(draw('bold 32px "FSD Broken"'), draw('bold 32px "FSD Declared"'))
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

// Variable fonts: a roman and an italic file of one family, as Google Fonts
// serves them (Montserrat, wght 100..900, default instance Thin). Registered
// with no descriptors, each declares its default instance's style with every
// field as from `auto`, so each keeps its own style (as with 1.1.1) and its
// wght axis takes every weight, never a synthetic bold.
const VF_ROMAN = 'Montserrat-wght-latin.woff2'
const VF_ITALIC = 'Montserrat-Italic-wght-latin.woff2'
const VF_STYLES = ['200 ', '', '500 ', 'bold ', '900 ', 'italic 200 ', 'italic ', 'italic bold ', 'italic 900 ']

GlobalFonts.register(readFileSync(path(VF_ROMAN)), 'FSD VF Declared', { weight: '100 900', style: 'normal' })
GlobalFonts.register(readFileSync(path(VF_ITALIC)), 'FSD VF Declared', { weight: '100 900', style: 'italic' })

for (const [family, register] of [
  ['FSD VF Buffer', (file: string, name: string) => GlobalFonts.register(readFileSync(path(file)), name)],
  ['FSD VF Path', (file: string, name: string) => GlobalFonts.registerFromPath(path(file), name)],
] as const) {
  for (const order of [
    [VF_ROMAN, VF_ITALIC],
    [VF_ITALIC, VF_ROMAN],
  ]) {
    const name = `${family} ${order[0] === VF_ROMAN ? 'roman first' : 'italic first'}`
    for (const file of order) register(file, name)
    test(`${name}: a roman and an italic variable font each draw their own style at every weight`, (t) => {
      const drawn = VF_STYLES.map((style) => draw(`${style}32px "${name}"`))
      for (const [i, style] of VF_STYLES.entries()) {
        t.deepEqual(drawn[i], draw(`${style}32px "FSD VF Declared"`), style || 'regular')
      }
      t.is(new Set(drawn.map((pixels) => pixels.toString('base64'))).size, VF_STYLES.length)
    })
  }
}

test('the Paragraph shaper engine draws each variable file in its own style too', (t) => {
  const drawParagraph = (family: string, fontWeight: number, fontStyle: 'normal' | 'italic') => {
    const paragraph = new Paragraph('Hamburgefonts', {
      fontFamily: family,
      fontSize: 32,
      fontWeight,
      fontStyle,
      engine: 'shaper',
    })
    paragraph.layout(1000)
    const ctx = createCanvas(320, 60).getContext('2d')
    fillParagraph(ctx, paragraph, 10, 10)
    return Buffer.from(ctx.getImageData(0, 0, 320, 60).data)
  }
  for (const [weight, style] of [
    [300, 'normal'],
    [700, 'normal'],
    [300, 'italic'],
    [700, 'italic'],
  ] as const) {
    t.deepEqual(
      drawParagraph('FSD VF Buffer italic first', weight, style),
      drawParagraph('FSD VF Declared', weight, style),
      `${style} ${weight}`,
    )
  }
})

test('a variable font and a static bold face: the static face draws bold, the axis the rest', (t) => {
  GlobalFonts.register(readFileSync(path(VF_ROMAN)), 'FSD VF Static')
  GlobalFonts.register(readFileSync(path('RMStatic-Bold.ttf')), 'FSD VF Static')
  GlobalFonts.register(readFileSync(path('RMStatic-Bold.ttf')), 'FSD VF Static Bold', { weight: 700 })
  t.deepEqual(draw('bold 32px "FSD VF Static"'), draw('bold 32px "FSD VF Static Bold"'))
  for (const style of ['200 ', '', '500 ']) {
    t.deepEqual(draw(`${style}32px "FSD VF Static"`), draw(`${style}32px "FSD VF Declared"`), style || 'regular')
  }
})

test('a variable font of a normal default instance with no descriptors is `auto`', (t) => {
  const robotoMono = readFileSync(path('RobotoMono-VariableFont_wght.ttf'))
  const bare = GlobalFonts.register(robotoMono, 'FSD VF Normal')
  const auto = GlobalFonts.register(robotoMono, 'FSD VF Normal', { weight: 'auto', style: 'auto', stretch: 'auto' })
  t.truthy(bare)
  t.is(auto?.typefaceId, bare?.typefaceId)
})
