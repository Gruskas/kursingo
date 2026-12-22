//! Reactive client-side authentication session context backed by `/api/v1/auth/session`.

use kurs_shared::auth::AuthUserResponse;
use leptos::prelude::*;

/// Shared reactive session state provided at the root of the Leptos app.
#[derive(Debug, Clone, Copy)]
pub struct AuthState {
    pub user: RwSignal<Option<AuthUserResponse>>,
    pub loaded: RwSignal<bool>,
}

impl AuthState {
    pub fn new() -> Self {
        Self {
            user: RwSignal::new(None),
            loaded: RwSignal::new(false),
        }
    }

    pub fn is_logged_in(&self) -> bool {
        self.user.get().is_some()
    }
}

impl Default for AuthState {
    fn default() -> Self {
        Self::new()
    }
}

/// Provides [`AuthState`] to the component tree and hydrates the active session
/// from `GET /api/v1/auth/session` on the client (returns `200 OK` even for guests).
pub fn provide_auth_context() -> AuthState {
    let state = AuthState::new();
    provide_context(state);

    #[cfg(target_arch = "wasm32")]
    {
        Effect::new(move |_| {
            leptos::task::spawn_local(async move {
                if let Ok(response) = gloo_net::http::Request::get("/api/v1/auth/session")
                    .send()
                    .await
                    && response.ok()
                    && let Ok(payload) = response
                        .json::<kurs_shared::auth::SessionStatusResponse>()
                        .await
                {
                    state.user.set(payload.user);
                }
                state.loaded.set(true);
            });
        });
    }

    state
}

/// Returns the current [`AuthState`] from context (or a logged-out fallback).
pub fn use_auth() -> AuthState {
    use_context::<AuthState>().unwrap_or_default()
}
