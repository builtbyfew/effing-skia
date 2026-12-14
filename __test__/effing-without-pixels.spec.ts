import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import test from 'ava'

import { Canvas, ImageData, LottieAnimation, createCanvas, loadImage } from '../index'
import { Paragraph, beginGroup, createCanvasWithoutPixels, endGroup, fillParagraph } from '../extensions'

// A canvas without pixels keeps a 2D context's state but drops every draw
// (docs/effing.md).

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

function pixel(canvas: Canvas, x: number, y: number) {
  return [...canvas.getContext('2d').getImageData(x, y, 1, 1).data]
}

test('it is a canvas of the size asked for', (t) => {
  const canvas = createCanvasWithoutPixels(1080, 1920)
  t.true(canvas instanceof Canvas)
  t.deepEqual([canvas.width, canvas.height], [1080, 1920])
  const ctx = canvas.getContext('2d')
  t.is(ctx.canvas, canvas)
  t.deepEqual([ctx.canvas.width, ctx.canvas.height], [1080, 1920])
})

test('its context keeps the state a context keeps', (t) => {
  const ctx = createCanvasWithoutPixels(400, 300).getContext('2d')
  ctx.translate(10, 20)
  ctx.save()
  ctx.scale(2, 3)
  t.is(ctx.getTransform().toString(), 'matrix(2, 0, 0, 3, 10, 20)')
  ctx.restore()
  t.is(ctx.getTransform().toString(), 'matrix(1, 0, 0, 1, 10, 20)')
  ctx.fillStyle = '#ff0000'
  ctx.font = 'bold 20px sans-serif'
  t.is(ctx.fillStyle, '#ff0000')
  t.is(ctx.font, 'bold 20px sans-serif')
  t.true(ctx.measureText('Hello').width > 0)
  ctx.beginPath()
  ctx.rect(0, 0, 50, 50)
  t.true(ctx.isPointInPath(30, 40))
  t.false(ctx.isPointInPath(70, 40))
})

test('measures text as a canvas with pixels does', (t) => {
  const withPixels = createCanvas(400, 300).getContext('2d')
  const without = createCanvasWithoutPixels(400, 300).getContext('2d')
  for (const ctx of [withPixels, without]) ctx.font = 'italic 31px sans-serif'
  const a = withPixels.measureText('Wavy text')
  const b = without.measureText('Wavy text')
  t.is(b.width, a.width)
  t.is(b.actualBoundingBoxAscent, a.actualBoundingBoxAscent)
  t.is(b.actualBoundingBoxDescent, a.actualBoundingBoxDescent)
})

test('drops every draw', async (t) => {
  const canvas = createCanvasWithoutPixels(64, 64)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#c33'
  ctx.fillRect(0, 0, 64, 64)
  ctx.strokeRect(4, 4, 20, 20)
  ctx.beginPath()
  ctx.arc(32, 32, 20, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  ctx.fillText('Hi', 10, 40)
  ctx.putImageData(new ImageData(new Uint8ClampedArray(64 * 64 * 4).fill(255), 64, 64), 0, 0)
  const source = createCanvas(16, 16)
  source.getContext('2d').fillRect(0, 0, 16, 16)
  ctx.drawImage(source, 0, 0, 64, 64)
  ctx.drawCanvas(source, 0, 0, 64, 64)
  const animation = LottieAnimation.loadFromData(readFileSync(join(ROOT, 'example/flat-lottie.json'), 'utf-8'))
  animation.render(ctx, { x: 0, y: 0, width: 64, height: 64 })
  ctx.drawImage(await loadImage(source.toBuffer('image/png')), 0, 0)
  beginGroup(ctx, { opacity: 0.5, filter: 'blur(2px)' })
  ctx.fillRect(0, 0, 64, 64)
  endGroup(ctx)
  const paragraph = new Paragraph('Hello', { fontFamily: 'sans-serif', fontSize: 20 })
  paragraph.layout(64)
  fillParagraph(ctx, paragraph, 0, 0)
  for (const [x, y] of [
    [0, 0],
    [32, 32],
    [63, 63],
  ]) {
    t.deepEqual(pixel(canvas, x, y), [0, 0, 0, 0], `${x},${y}`)
  }
  t.deepEqual(
    [...ctx.getImageData(0, 0, 64, 64).data].filter((v) => v !== 0),
    [],
  )
})

test('draws nothing into another canvas', (t) => {
  const canvas = createCanvasWithoutPixels(16, 16)
  canvas.getContext('2d').fillRect(0, 0, 16, 16)
  const target = createCanvas(16, 16)
  const ctx = target.getContext('2d')
  ctx.drawImage(canvas, 0, 0)
  ctx.fillStyle = ctx.createPattern(canvas, 'repeat')!
  ctx.fillRect(0, 0, 16, 16)
  t.deepEqual(pixel(target, 8, 8), [0, 0, 0, 0])
})

test('encodes as a canvas without pixels does', async (t) => {
  const canvas = createCanvasWithoutPixels(32, 32)
  canvas.getContext('2d').fillRect(0, 0, 32, 32)
  await t.throwsAsync(canvas.encode('png'), { name: 'IndexSizeError' })
  t.throws(() => canvas.encodeSync('png'), { name: 'IndexSizeError' })
  t.throws(() => canvas.toBuffer('image/png'), { name: 'IndexSizeError' })
  t.is(canvas.toDataURL(), 'data:,')
  t.is(await new Promise((resolve) => canvas.toBlob(resolve)), null)
})

test('stays without pixels when resized or given context options', (t) => {
  const canvas = createCanvasWithoutPixels(32, 32)
  canvas.width = 100
  canvas.height = 50
  t.deepEqual([canvas.width, canvas.height], [100, 50])
  const ctx = canvas.getContext('2d', { alpha: false })
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, 100, 50)
  t.deepEqual(pixel(canvas, 10, 10), [0, 0, 0, 0])
  const sized = createCanvasWithoutPixels(0, 10)
  sized.width = 20
  sized.getContext('2d').fillRect(0, 0, 20, 10)
  t.deepEqual(pixel(sized, 5, 5), [0, 0, 0, 0])
})

test('leaves the canvases made by createCanvas as they were', (t) => {
  createCanvasWithoutPixels(8, 8)
  const canvas = createCanvas(8, 8)
  const ctx = canvas.getContext('2d')
  ctx.fillRect(0, 0, 8, 8)
  t.deepEqual(pixel(canvas, 4, 4), [0, 0, 0, 255])
  canvas.width = 9
  ctx.fillRect(0, 0, 9, 8)
  t.deepEqual(pixel(canvas, 4, 4), [0, 0, 0, 255])
})

test('reads its arguments as createCanvas does', (t) => {
  for (const args of [
    [undefined, undefined],
    [NaN, 10],
    [0.5, 7],
    ['12', 'x'],
    [-1, 5],
    [2 ** 32 + 5, 3],
  ] as const) {
    // @ts-expect-error -- arguments createCanvas also takes at run time
    const canvas = createCanvas(...args)
    // @ts-expect-error -- as above
    const without = createCanvasWithoutPixels(...args)
    t.deepEqual([without.width, without.height], [canvas.width, canvas.height], JSON.stringify(args))
  }
})

test('keeps its state at any size', (t) => {
  for (const [width, height] of [
    [0, 10],
    [100000, 100000],
  ]) {
    const ctx = createCanvasWithoutPixels(width, height).getContext('2d')
    ctx.translate(3, 4)
    t.is(ctx.getTransform().f, 4, `${width}x${height}`)
  }
})
