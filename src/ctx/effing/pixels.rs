//! Canvases without pixels: `createCanvasWithoutPixels` in `extensions.js`.
//! See "Canvases without pixels" in `docs/effing.md`.
//!
//! A raster context whose canvas never gets pixels. It holds the 1x1
//! stand-in surface a canvas without pixels holds (`PixelState`), so nothing
//! of the canvas's size is allocated or reported to V8, but unlike such a
//! canvas it keeps its state: `paint_canvas` lets transforms, clips and the
//! rest through, while `draws_nothing`, `render_passes` and the guards in
//! `drawImage`, `drawCanvas`, `putImageData` and Lottie `render` drop every
//! draw before it records or rasterises anything, and `has_pixels` says it
//! has none, so reads and encodes behave as on a canvas without pixels. A
//! group is a plain save (`begin_group`), and `reset` still resets the
//! recorder, which records the saves and clips.

use napi::bindgen_prelude::*;

use crate::ctx::Context;
use crate::sk::ColorSpace;
use crate::webidl::{self, CanvasPixelFormat};
use crate::{CanvasElement, canvas_height, canvas_width, constructor_size, replace_context};

impl Context {
  /// A raster context of `width` x `height` without pixels: it does what a
  /// context does but draw, at any size.
  pub(crate) fn without_pixels(
    width: u32,
    height: u32,
    color_space: ColorSpace,
    alpha: bool,
    pixel_format: CanvasPixelFormat,
  ) -> Result<Self> {
    let mut context = Context::new_with_alpha(1, 1, color_space, alpha, pixel_format)?;
    context.width = width;
    context.height = height;
    context.discards_pixels = true;
    if let Some(ref recorder) = context.page_recorder {
      recorder.borrow_mut().reset(width as f32, height as f32);
    }
    Ok(context)
  }

  /// The context a canvas gets in place of `old` (on a resize, or from
  /// `getContext` options): one without pixels if `old` has none by design.
  pub(crate) fn new_in_place_of(
    old: &Context,
    width: u32,
    height: u32,
    color_space: ColorSpace,
    alpha: bool,
    pixel_format: CanvasPixelFormat,
  ) -> Result<Self> {
    if old.discards_pixels {
      Context::without_pixels(width, height, color_space, alpha, pixel_format)
    } else {
      Context::new_with_alpha(width, height, color_space, alpha, pixel_format)
    }
  }
}

/// Makes `canvas`, a new canvas of 0 x 0 (which allocates nothing), a canvas
/// of `width` x `height` without pixels, the arguments read as `createCanvas`
/// reads them; what `createCanvasWithoutPixels` in `extensions.js` does. A
/// function rather than a method, so `Canvas` stays identical to upstream's.
#[napi]
pub fn discard_pixels(
  env: &Env,
  canvas: &mut CanvasElement,
  width: Unknown,
  height: Unknown,
) -> Result<()> {
  let width = constructor_size::<webidl::CanvasSetWidth>(env, width, canvas_width)?;
  let height = constructor_size::<webidl::CanvasSetHeight>(env, height, canvas_height)?;
  let context = Context::without_pixels(
    width,
    height,
    ColorSpace::default(),
    true,
    CanvasPixelFormat::Unorm8,
  )?;
  replace_context(env, &mut canvas.ctx.context, context)?;
  canvas.width = width;
  canvas.height = height;
  Ok(())
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::ctx::PixelState;

  fn without_pixels(width: u32, height: u32) -> Context {
    Context::without_pixels(
      width,
      height,
      ColorSpace::default(),
      true,
      CanvasPixelFormat::Unorm8,
    )
    .expect("context without pixels")
  }

  #[test]
  fn it_holds_only_the_stand_in() {
    let mut ctx = without_pixels(1080, 1920);
    assert_eq!((ctx.width, ctx.height), (1080, 1920));
    assert_eq!((ctx.surface.width(), ctx.surface.height()), (1, 1));
    assert_eq!(ctx.surface_bytes(), 4);
    assert_eq!(ctx.pixel_state, PixelState::Ready);
    assert!(!ctx.has_pixels());
    ctx.fill_rect(0.0, 0.0, 1080.0, 1920.0).unwrap();
    ctx.flush();
    assert_eq!(ctx.surface_bytes(), 4);
  }

  // A draw is dropped before it records or charges anything.
  fn recorded(ctx: &Context) -> (u64, usize) {
    let recorder = ctx.page_recorder.as_ref().unwrap().borrow();
    (recorder.content_version(), recorder.pending_bytes())
  }

  #[test]
  fn it_records_no_draw() {
    let mut ctx = without_pixels(300, 200);
    let before = recorded(&ctx);
    ctx.fill_rect(10.0, 10.0, 20.0, 20.0).unwrap();
    ctx.stroke_rect(10.0, 10.0, 20.0, 20.0).unwrap();
    ctx.clear_rect(0.0, 0.0, 5.0, 5.0).unwrap();
    let mut path = crate::sk::Path::new();
    path.add_rect(0.0, 0.0, 50.0, 50.0);
    ctx
      .fill(Some(&mut path.clone()), crate::sk::FillType::Winding)
      .unwrap();
    ctx.stroke(Some(&mut path)).unwrap();
    ctx.fill_text("Hello", 10.0, 50.0, f32::MAX).unwrap();
    ctx.stroke_text("Hello", 10.0, 50.0, f32::MAX).unwrap();
    assert_eq!(recorded(&ctx), before);
    let data = ctx
      .get_image_data(0, 0, 1, 1, ColorSpace::default())
      .unwrap();
    assert_eq!(data, vec![0, 0, 0, 0]);
  }

  // reset() clears the saves and clips it records, as on a canvas with
  // pixels, so a canvas reset each frame does not grow.
  #[test]
  fn reset_clears_what_it_records() {
    let mut ctx = without_pixels(300, 200);
    ctx.reset();
    let after_one = recorded(&ctx).1;
    for _ in 0..100 {
      let mut path = crate::sk::Path::new();
      path.add_rect(0.0, 0.0, 50.0, 50.0);
      ctx.clip(Some(&mut path), crate::sk::FillType::Winding);
      ctx.save();
      ctx.reset();
    }
    assert_eq!(recorded(&ctx).1, after_one);
    assert!(ctx.states.is_empty());
  }

  #[test]
  fn it_keeps_its_state() {
    let mut ctx = without_pixels(300, 200);
    ctx.translate(10.0, 20.0);
    assert!(ctx.paint_canvas());
    assert_eq!(ctx.state.transform.get_transform().e, 10.0);
  }
}
