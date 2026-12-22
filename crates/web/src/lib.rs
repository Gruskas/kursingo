//! Leptos web frontend (SSR + WebAssembly hydration).

// Large composed pages (organizer dashboard, account dashboard) exceed the default
// query-depth limit when monomorphized for the hydrate target.
#![recursion_limit = "512"]

pub mod app;
pub mod auth;
pub mod components;
pub mod data;
pub mod design_system;
pub mod i18n;
pub mod pages;
pub mod parallax;
pub mod theme;

#[cfg(feature = "hydrate")]
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn hydrate() {
    console_error_panic_hook::set_once();
    leptos::mount::hydrate_body(app::App);
}
