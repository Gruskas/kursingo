//! Reactive client-side authentication session context backed by `/api/v1/auth/session`
//! and Fiverr-style client/organizer workspace mode switching.

use kurs_shared::auth::{AccountMode, AccountRole, AuthUserResponse};
use leptos::prelude::*;

#[cfg(target_arch = "wasm32")]
const MODE_STORAGE_KEY: &str = "kurs_account_mode";

#[cfg(target_arch = "wasm32")]
mod storage {
    use kurs_shared::auth::AccountMode;
    use wasm_bindgen::prelude::*;

    use super::MODE_STORAGE_KEY;

    #[wasm_bindgen]
    extern "C" {
        #[wasm_bindgen(js_namespace = ["window", "localStorage"], js_name = getItem, catch)]
        fn get_item(key: &str) -> Result<Option<String>, JsValue>;

        #[wasm_bindgen(js_namespace = ["window", "localStorage"], js_name = setItem, catch)]
        fn set_item(key: &str, value: &str) -> Result<(), JsValue>;

        #[wasm_bindgen(js_namespace = ["window", "localStorage"], js_name = removeItem, catch)]
        fn remove_item(key: &str) -> Result<(), JsValue>;
    }

    pub fn load_mode() -> Option<AccountMode> {
        get_item(MODE_STORAGE_KEY)
            .ok()
            .flatten()
            .and_then(|raw| AccountMode::parse(&raw))
    }

    pub fn save_mode(mode: AccountMode) {
        let _ = set_item(MODE_STORAGE_KEY, mode.as_str());
    }

    pub fn clear_mode() {
        let _ = remove_item(MODE_STORAGE_KEY);
    }
}

pub fn user_has_organizer_access(user: &AuthUserResponse) -> bool {
    user.roles
        .iter()
        .any(|role| matches!(role, AccountRole::Organizer | AccountRole::Admin))
}

#[cfg(target_arch = "wasm32")]
fn user_has_mode_role(user: &AuthUserResponse, mode: AccountMode) -> bool {
    match mode {
        AccountMode::Customer => user.roles.contains(&AccountRole::Customer),
        AccountMode::Organizer => user_has_organizer_access(user),
    }
}

fn default_mode_for_user(user: &AuthUserResponse, stored: Option<AccountMode>) -> AccountMode {
    match stored {
        Some(AccountMode::Organizer) if user_has_organizer_access(user) => AccountMode::Organizer,
        Some(AccountMode::Customer) => AccountMode::Customer,
        _ => {
            if !user.roles.contains(&AccountRole::Customer) && user_has_organizer_access(user) {
                AccountMode::Organizer
            } else {
                AccountMode::Customer
            }
        }
    }
}

/// Shared reactive session state provided at the root of the Leptos app.
#[derive(Debug, Clone, Copy)]
pub struct AuthState {
    pub user: RwSignal<Option<AuthUserResponse>>,
    pub loaded: RwSignal<bool>,
    pub mode: RwSignal<AccountMode>,
    pub switching_mode: RwSignal<bool>,
}

impl AuthState {
    pub fn new() -> Self {
        Self {
            user: RwSignal::new(None),
            loaded: RwSignal::new(false),
            mode: RwSignal::new(AccountMode::Customer),
            switching_mode: RwSignal::new(false),
        }
    }

    pub fn is_logged_in(&self) -> bool {
        self.user.get().is_some()
    }

    pub fn is_organizer_mode(&self) -> bool {
        self.mode.get() == AccountMode::Organizer
    }

    pub fn set_mode(&self, mode: AccountMode) {
        self.mode.set(mode);
        #[cfg(target_arch = "wasm32")]
        storage::save_mode(mode);
    }

    pub fn set_authenticated_user(&self, user: AuthUserResponse) {
        #[cfg(target_arch = "wasm32")]
        let stored = storage::load_mode();
        #[cfg(not(target_arch = "wasm32"))]
        let stored = None;

        let initial_mode = default_mode_for_user(&user, stored);
        self.mode.set(initial_mode);
        #[cfg(target_arch = "wasm32")]
        storage::save_mode(initial_mode);
        self.user.set(Some(user));
    }

    pub fn clear_session(&self) {
        self.user.set(None);
        self.mode.set(AccountMode::Customer);
        #[cfg(target_arch = "wasm32")]
        storage::clear_mode();
    }
}

impl Default for AuthState {
    fn default() -> Self {
        Self::new()
    }
}

/// Switches between client and organizer mode.
///
/// If the account already holds the target role, the switch completes immediately.
/// Otherwise, calls `POST /api/v1/auth/mode` once to activate the role (and
/// initialize the organizer profile on first switch) before invoking `on_done`.
pub fn switch_account_mode<F>(auth: AuthState, target: AccountMode, on_done: F)
where
    F: FnOnce(Result<(), String>) + 'static,
{
    #[cfg(target_arch = "wasm32")]
    {
        if auth.switching_mode.get_untracked() {
            return;
        }
        let Some(current_user) = auth.user.get_untracked() else {
            on_done(Err("Wymagane logowanie.".to_string()));
            return;
        };

        if user_has_mode_role(&current_user, target) {
            auth.set_mode(target);
            on_done(Ok(()));
            return;
        }

        auth.switching_mode.set(true);
        leptos::task::spawn_local(async move {
            let payload = kurs_shared::auth::SwitchModeRequest { mode: target };
            let result = crate::data::api::post_json::<
                kurs_shared::auth::SwitchModeRequest,
                AuthUserResponse,
            >("/api/v1/auth/mode", &payload)
            .await;

            match result {
                Ok(updated_user) => {
                    auth.user.set(Some(updated_user));
                    auth.set_mode(target);
                    auth.switching_mode.set(false);
                    on_done(Ok(()));
                }
                Err(message) => {
                    auth.switching_mode.set(false);
                    on_done(Err(message));
                }
            }
        });
    }

    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = (auth, target, on_done);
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
                    match payload.user {
                        Some(user) => state.set_authenticated_user(user),
                        None => state.clear_session(),
                    }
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
