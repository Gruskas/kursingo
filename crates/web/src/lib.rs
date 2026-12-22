//! Leptos web frontend (SSR + WebAssembly hydration).

pub mod app;
pub mod auth;
pub mod components;
pub mod data;
pub mod design_system;
pub mod i18n;
pub mod pages;

#[cfg(feature = "hydrate")]
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn hydrate() {
    console_error_panic_hook::set_once();
    leptos::mount::hydrate_body(app::App);
}
