//! Header chat badge: icon link to the inbox with an unread counter.
//!
//! The counter is fetched after hydration and refreshed every 15 seconds; failures are
//! ignored because the badge is purely informational.

use leptos::prelude::*;

use crate::auth::use_auth;
use crate::design_system::IconMessage;

#[cfg(target_arch = "wasm32")]
use kurs_shared::chat::ChatUnreadResponse;

#[cfg(target_arch = "wasm32")]
use crate::data::api::get_json;

/// Caps very large totals so the pill never breaks the header layout.
fn unread_label(count: i64) -> String {
    if count > 99 {
        "99+".to_string()
    } else {
        count.to_string()
    }
}

#[component]
pub fn ChatBadge(#[prop(optional, into)] class: String) -> impl IntoView {
    let auth = use_auth();
    let (unread, set_unread) = signal(0i64);

    #[cfg(target_arch = "wasm32")]
    {
        let refresh = move || {
            leptos::task::spawn_local(async move {
                if let Ok(payload) = get_json::<ChatUnreadResponse>("/api/v1/chat/unread").await {
                    set_unread.set(payload.unread_total);
                }
            });
        };

        Effect::new(move |_| {
            if auth.is_logged_in() {
                refresh();
            } else {
                set_unread.set(0);
            }
        });

        if let Ok(handle) = leptos::leptos_dom::helpers::set_interval_with_handle(
            move || {
                if auth.is_logged_in() {
                    refresh();
                }
            },
            std::time::Duration::from_secs(15),
        ) {
            on_cleanup(move || handle.clear());
        }
    }

    let base = "relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-line bg-surface-subtle/70 text-ink-secondary shadow-xs transition-all duration-200 hover:border-brand-300 hover:bg-surface-subtle hover:text-brand-600 focus-ring";
    let classes = if class.is_empty() {
        base.to_string()
    } else {
        format!("{base} {class}")
    };

    #[cfg(not(target_arch = "wasm32"))]
    let _ = set_unread;

    view! {
        {move || {
            auth.is_logged_in()
                .then(|| {
                    view! {
                        <a href="/wiadomosci" aria-label="Wiadomości" title="Wiadomości" class=classes.clone()>
                            <IconMessage class="h-5 w-5"/>
                            {move || {
                                let count = unread.get();
                                (count > 0)
                                    .then(|| {
                                        view! {
                                            <span class="absolute -right-1 -top-1 inline-flex min-w-[1.125rem] items-center justify-center rounded-full bg-brand-500 px-1 text-[10px] font-bold leading-[1.125rem] text-white">
                                                {unread_label(count)}
                                            </span>
                                        }
                                    })
                            }}
                        </a>
                    }
                })
        }}
    }
}
