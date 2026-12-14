//! Effing's additions to the 2D context: compositing groups, the paragraph
//! primitive, unsnapped text, filter layers sized to their content and
//! canvases without pixels. See `docs/effing.md`.

mod filter_layer;
mod group;
mod paragraph;
mod pixels;
pub(crate) mod raster;
mod text;
