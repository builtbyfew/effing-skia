// Effing's additions, kept off the main entry so that `@effing/skia` itself
// stays a drop-in for `@napi-rs/canvas`. See docs/effing.md.
const {
  CanvasElement,
  Paragraph,
  beginGroup,
  discardPixels,
  endGroup,
  fillParagraph,
  fontRevision,
  getEncodeThreads,
  strokeParagraph,
} = require('./js-binding.js')

// Made at 0 x 0, which allocates nothing, then sized without pixels.
function createCanvasWithoutPixels(width, height) {
  const canvas = new CanvasElement(0, 0)
  discardPixels(canvas, width, height)
  return canvas
}

module.exports = {
  Paragraph,
  beginGroup,
  createCanvasWithoutPixels,
  endGroup,
  fillParagraph,
  fontRevision,
  getEncodeThreads,
  strokeParagraph,
}
