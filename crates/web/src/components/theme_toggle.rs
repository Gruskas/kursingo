//! Animated light/dark theme toggle button with circular sphere reveal origin tracking.

use leptos::prelude::*;

use crate::design_system::{IconMoon, IconSun};
use crate::theme::use_theme;

/// Circular icon button that triggers the expanding dark-mode sphere transition from its center.
#[component]
pub fn ThemeToggle(#[prop(optional, into)] class: String) -> impl IntoView {
    let theme = use_theme();
    let btn_ref = NodeRef::<leptos::html::Button>::new();

    let on_click = move |ev: leptos::ev::MouseEvent| {
        #[cfg(target_arch = "wasm32")]
        {
            let el_val = btn_ref
                .get()
                .map(wasm_bindgen::JsValue::from)
                .unwrap_or(wasm_bindgen::JsValue::NULL);
            theme.toggle_from(&el_val, ev.client_x() as f64, ev.client_y() as f64);
        }

        #[cfg(not(target_arch = "wasm32"))]
        {
            let _ = (&ev, &btn_ref);
            theme.toggle_at(0.0, 0.0);
        }
    };

    let base = "relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-line bg-surface-subtle/70 text-ink-secondary shadow-xs transition-all duration-200 hover:border-brand-300 hover:bg-surface-subtle hover:text-brand-600 active:scale-95 cursor-pointer focus-ring";
    let classes = if class.is_empty() {
        base.to_string()
    } else {
        format!("{base} {class}")
    };

    view! {
        <button
            node_ref=btn_ref
            type="button"
            on:click=on_click
            aria-label=move || {
                if theme.is_dark.get() {
                    "Włącz tryb jasny"
                } else {
                    "Włącz tryb ciemny"
                }
            }
            aria-pressed=move || theme.is_dark.get().to_string()
            title=move || {
                if theme.is_dark.get() {
                    "Przełącz na tryb jasny"
                } else {
                    "Przełącz na tryb ciemny"
                }
            }
            class=classes
        >
            <span class="pointer-events-none relative flex h-4.5 w-4.5 items-center justify-center">
                <IconMoon class="h-[18px] w-[18px] transition-all duration-300 scale-100 rotate-0 opacity-100 dark:scale-0 dark:-rotate-90 dark:opacity-0"/>
                <IconSun class="absolute h-[18px] w-[18px] text-warning-600 transition-all duration-300 scale-0 rotate-90 opacity-0 dark:scale-100 dark:rotate-0 dark:opacity-100"/>
            </span>
        </button>
    }
}
