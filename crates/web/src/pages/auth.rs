//! Polish login (`/logowanie`) and registration (`/rejestracja`) pages.

use kurs_shared::auth::{
    RegisterRole, normalize_and_validate_display_name, normalize_and_validate_email,
    validate_password,
};
use leptos::prelude::*;
use leptos_meta::Title;
use leptos_router::hooks::use_navigate;

use crate::auth::use_auth;
use crate::design_system::{
    BrandMark, ButtonSize, ButtonVariant, Card, CardPadding, IconCheckCircle, IconShieldCheck,
    button::compose_button_classes,
};

#[cfg(target_arch = "wasm32")]
async fn submit_auth_json<T: serde::Serialize>(
    url: &str,
    payload: &T,
) -> Result<kurs_shared::auth::AuthUserResponse, String> {
    use gloo_net::http::Request;

    let body = serde_json::to_string(payload)
        .map_err(|_| "Nie udało się przygotować danych formularza.".to_string())?;

    let response = Request::post(url)
        .header("Content-Type", "application/json")
        .body(body)
        .map_err(|_| "Nie udało się wysłać żądania.".to_string())?
        .send()
        .await
        .map_err(|_| "Brak połączenia z serwerem. Spróbuj ponownie.".to_string())?;

    if response.ok() {
        response
            .json::<kurs_shared::auth::AuthUserResponse>()
            .await
            .map_err(|_| "Otrzymano nieprawidłową odpowiedź serwera.".to_string())
    } else {
        let fallback = "Nie udało się wykonać operacji. Spróbuj ponownie.".to_string();
        match response.json::<kurs_shared::ApiErrorBody>().await {
            Ok(err) => Err(err.message),
            Err(_) => Err(fallback),
        }
    }
}

#[component]
fn AuthShell(
    #[prop(into)] page_title: String,
    #[prop(into)] heading: String,
    #[prop(into)] subtitle: String,
    children: Children,
) -> impl IntoView {
    view! {
        <Title text=page_title/>
        <div class="relative min-h-screen flex flex-col bg-canvas">
            <div
                aria-hidden="true"
                class="pointer-events-none absolute inset-x-0 top-0 h-[26rem] bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,rgba(109,74,255,0.10),transparent_72%)]"
            />

            <header class="relative px-5 py-5 sm:px-8">
                <div class="mx-auto flex max-w-5xl items-center justify-between">
                    <a href="/" class="inline-flex items-center gap-2.5 rounded-lg focus-ring">
                        <BrandMark class="h-8 w-8 shrink-0"/>
                        <span class="font-display text-lg font-bold tracking-[-0.02em] text-ink">
                            "kurs"
                        </span>
                    </a>
                    <a
                        href="/"
                        class="text-sm font-medium text-ink-secondary transition-colors hover:text-ink"
                    >
                        "Wróć na stronę główną"
                    </a>
                </div>
            </header>

            <main class="relative flex flex-1 items-center justify-center px-5 py-10 sm:px-6">
                <div class="w-full max-w-md">
                    <div class="text-center">
                        <h1 class="font-display text-2xl font-bold tracking-[-0.02em] text-ink sm:text-3xl">
                            {heading}
                        </h1>
                        <p class="mt-2 text-sm leading-relaxed text-ink-secondary">
                            {subtitle}
                        </p>
                    </div>

                    <Card padding=CardPadding::Lg class="mt-7">
                        {children()}
                    </Card>

                    <p class="mt-5 flex items-center justify-center gap-1.5 text-center text-xs text-ink-muted">
                        <IconShieldCheck class="h-3.5 w-3.5 text-brand-500"/>
                        "Hasła zabezpieczamy algorytmem Argon2id i sesjami HttpOnly."
                    </p>
                </div>
            </main>
        </div>
    }
}

#[component]
pub fn LoginPage() -> impl IntoView {
    let auth = use_auth();
    let navigate = use_navigate();
    let (email, set_email) = signal(String::new());
    let (password, set_password) = signal(String::new());
    let (submitting, set_submitting) = signal(false);
    let (error_msg, set_error_msg) = signal(Option::<String>::None);
    let (success_name, set_success_name) = signal(Option::<String>::None);

    let on_submit = move |ev: leptos::ev::SubmitEvent| {
        ev.prevent_default();
        set_error_msg.set(None);
        set_success_name.set(None);

        let email_val = match normalize_and_validate_email(&email.get_untracked()) {
            Ok(v) => v,
            Err(msg) => {
                set_error_msg.set(Some(msg.to_string()));
                return;
            }
        };

        let password_val = password.get_untracked();
        if password_val.is_empty() {
            set_error_msg.set(Some("Wpisz swoje hasło.".to_string()));
            return;
        }

        #[cfg(target_arch = "wasm32")]
        {
            set_submitting.set(true);
            let navigate = navigate.clone();
            let payload = kurs_shared::auth::LoginRequest {
                email: email_val,
                password: password_val,
            };
            leptos::task::spawn_local(async move {
                match submit_auth_json("/api/v1/auth/login", &payload).await {
                    Ok(user) => {
                        set_success_name.set(Some(user.display_name.clone()));
                        auth.user.set(Some(user));
                        navigate("/", Default::default());
                    }
                    Err(msg) => set_error_msg.set(Some(msg)),
                }
                set_submitting.set(false);
            });
        }

        #[cfg(not(target_arch = "wasm32"))]
        {
            let _ = (&auth, &navigate, email_val, password_val);
            set_submitting.set(false);
        }
    };

    view! {
        <AuthShell
            page_title="Zaloguj się — Kurs"
            heading="Witaj z powrotem"
            subtitle="Zaloguj się, aby zarządzać zapisami lub swoimi grupami zajęć."
        >
            <form on:submit=on_submit class="space-y-4">
                <div class="flex flex-col gap-1.5">
                    <label for="login-email" class="text-xs font-medium text-ink-secondary">
                        "Adres e-mail"
                    </label>
                    <input
                        id="login-email"
                        name="email"
                        type="email"
                        autocomplete="email"
                        required=true
                        placeholder="anna@example.pl"
                        prop:value=move || email.get()
                        on:input=move |ev| set_email.set(event_target_value(&ev))
                        class="h-11 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3.5 text-sm text-ink placeholder:text-ink-muted shadow-xs transition-colors hover:border-brand-300 focus:border-brand-500 focus-ring"
                    />
                </div>

                <div class="flex flex-col gap-1.5">
                    <label for="login-password" class="text-xs font-medium text-ink-secondary">
                        "Hasło"
                    </label>
                    <input
                        id="login-password"
                        name="password"
                        type="password"
                        autocomplete="current-password"
                        required=true
                        placeholder="Minimum 8 znaków"
                        prop:value=move || password.get()
                        on:input=move |ev| set_password.set(event_target_value(&ev))
                        class="h-11 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3.5 text-sm text-ink placeholder:text-ink-muted shadow-xs transition-colors hover:border-brand-300 focus:border-brand-500 focus-ring"
                    />
                </div>

                <Show when=move || error_msg.get().is_some()>
                    <div
                        role="alert"
                        class="rounded-[var(--radius-control)] border border-danger-600/20 bg-danger-50 px-3.5 py-2.5 text-xs font-medium text-danger-600"
                    >
                        {move || error_msg.get().unwrap_or_default()}
                    </div>
                </Show>

                <Show when=move || success_name.get().is_some()>
                    <div
                        role="status"
                        class="flex items-start gap-2 rounded-[var(--radius-control)] border border-success-600/20 bg-success-50 px-3.5 py-2.5 text-xs font-medium text-success-600"
                    >
                        <IconCheckCircle class="h-4 w-4 shrink-0 mt-0.5"/>
                        <span>
                            {move || format!(
                                "Zalogowano pomyślnie jako {}. ",
                                success_name.get().unwrap_or_default()
                            )}
                            <a href="/" class="font-semibold underline hover:text-ink">
                                "Przejdź na stronę główną"
                            </a>
                        </span>
                    </div>
                </Show>

                <button
                    type="submit"
                    disabled=move || submitting.get()
                    class=compose_button_classes(ButtonVariant::Primary, ButtonSize::Lg, true, "")
                >
                    {move || if submitting.get() { "Logowanie..." } else { "Zaloguj się" }}
                </button>
            </form>

            <p class="mt-6 border-t border-line pt-5 text-center text-sm text-ink-secondary">
                "Nie masz jeszcze konta? "
                <a href="/rejestracja" class="font-semibold text-brand-600 hover:text-brand-700">
                    "Załóż konto"
                </a>
            </p>
        </AuthShell>
    }
}

#[component]
pub fn RegisterPage() -> impl IntoView {
    let auth = use_auth();
    let navigate = use_navigate();
    let (account_kind, set_account_kind) = signal(RegisterRole::Customer);
    let (display_name, set_display_name) = signal(String::new());
    let (email, set_email) = signal(String::new());
    let (password, set_password) = signal(String::new());
    let (submitting, set_submitting) = signal(false);
    let (error_msg, set_error_msg) = signal(Option::<String>::None);
    let (success_name, set_success_name) = signal(Option::<String>::None);

    let on_submit = move |ev: leptos::ev::SubmitEvent| {
        ev.prevent_default();
        set_error_msg.set(None);
        set_success_name.set(None);

        let name_val = match normalize_and_validate_display_name(&display_name.get_untracked()) {
            Ok(v) => v,
            Err(msg) => {
                set_error_msg.set(Some(msg.to_string()));
                return;
            }
        };

        let email_val = match normalize_and_validate_email(&email.get_untracked()) {
            Ok(v) => v,
            Err(msg) => {
                set_error_msg.set(Some(msg.to_string()));
                return;
            }
        };

        let password_val = password.get_untracked();
        if let Err(msg) = validate_password(&password_val) {
            set_error_msg.set(Some(msg.to_string()));
            return;
        }

        let role = account_kind.get_untracked();

        #[cfg(target_arch = "wasm32")]
        {
            set_submitting.set(true);
            let navigate = navigate.clone();
            let payload = kurs_shared::auth::RegisterRequest {
                email: email_val,
                password: password_val,
                display_name: name_val,
                account_kind: role,
            };
            leptos::task::spawn_local(async move {
                match submit_auth_json("/api/v1/auth/register", &payload).await {
                    Ok(user) => {
                        set_success_name.set(Some(user.display_name.clone()));
                        auth.user.set(Some(user));
                        navigate("/", Default::default());
                    }
                    Err(msg) => set_error_msg.set(Some(msg)),
                }
                set_submitting.set(false);
            });
        }

        #[cfg(not(target_arch = "wasm32"))]
        {
            let _ = (&auth, &navigate, name_val, email_val, password_val, role);
            set_submitting.set(false);
        }
    };

    view! {
        <AuthShell
            page_title="Załóż konto — Kurs"
            heading="Utwórz darmowe konto"
            subtitle="Wybierz, czy chcesz odkrywać zajęcia, czy publikować własną ofertę."
        >
            <div
                class="mb-5 grid grid-cols-2 gap-1.5 rounded-[var(--radius-control)] border border-line bg-canvas p-1"
                role="radiogroup"
                aria-label="Typ konta"
            >
                <button
                    type="button"
                    role="radio"
                    aria-checked=move || (account_kind.get() == RegisterRole::Customer).to_string()
                    on:click=move |_| set_account_kind.set(RegisterRole::Customer)
                    class=move || {
                        if account_kind.get() == RegisterRole::Customer {
                            "rounded-[0.45rem] bg-surface px-3 py-2 text-xs font-semibold text-ink shadow-xs transition-all cursor-pointer focus-ring"
                        } else {
                            "rounded-[0.45rem] px-3 py-2 text-xs font-medium text-ink-secondary transition-all hover:text-ink cursor-pointer focus-ring"
                        }
                    }
                >
                    "Uczestnik / rodzic"
                </button>
                <button
                    type="button"
                    role="radio"
                    aria-checked=move || (account_kind.get() == RegisterRole::Organizer).to_string()
                    on:click=move |_| set_account_kind.set(RegisterRole::Organizer)
                    class=move || {
                        if account_kind.get() == RegisterRole::Organizer {
                            "rounded-[0.45rem] bg-surface px-3 py-2 text-xs font-semibold text-ink shadow-xs transition-all cursor-pointer focus-ring"
                        } else {
                            "rounded-[0.45rem] px-3 py-2 text-xs font-medium text-ink-secondary transition-all hover:text-ink cursor-pointer focus-ring"
                        }
                    }
                >
                    "Organizator"
                </button>
            </div>

            <form on:submit=on_submit class="space-y-4">
                <div class="flex flex-col gap-1.5">
                    <label for="register-name" class="text-xs font-medium text-ink-secondary">
                        {move || if account_kind.get() == RegisterRole::Organizer {
                            "Nazwa organizatora lub imię i nazwisko"
                        } else {
                            "Imię i nazwisko"
                        }}
                    </label>
                    <input
                        id="register-name"
                        name="display_name"
                        type="text"
                        autocomplete="name"
                        required=true
                        placeholder=move || if account_kind.get() == RegisterRole::Organizer {
                            "np. Studio Ruchu Kort"
                        } else {
                            "np. Anna Kowalska"
                        }
                        prop:value=move || display_name.get()
                        on:input=move |ev| set_display_name.set(event_target_value(&ev))
                        class="h-11 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3.5 text-sm text-ink placeholder:text-ink-muted shadow-xs transition-colors hover:border-brand-300 focus:border-brand-500 focus-ring"
                    />
                </div>

                <div class="flex flex-col gap-1.5">
                    <label for="register-email" class="text-xs font-medium text-ink-secondary">
                        "Adres e-mail"
                    </label>
                    <input
                        id="register-email"
                        name="email"
                        type="email"
                        autocomplete="email"
                        required=true
                        placeholder="anna@example.pl"
                        prop:value=move || email.get()
                        on:input=move |ev| set_email.set(event_target_value(&ev))
                        class="h-11 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3.5 text-sm text-ink placeholder:text-ink-muted shadow-xs transition-colors hover:border-brand-300 focus:border-brand-500 focus-ring"
                    />
                </div>

                <div class="flex flex-col gap-1.5">
                    <label for="register-password" class="text-xs font-medium text-ink-secondary">
                        "Hasło"
                    </label>
                    <input
                        id="register-password"
                        name="password"
                        type="password"
                        autocomplete="new-password"
                        required=true
                        placeholder="Minimum 8 znaków"
                        prop:value=move || password.get()
                        on:input=move |ev| set_password.set(event_target_value(&ev))
                        class="h-11 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3.5 text-sm text-ink placeholder:text-ink-muted shadow-xs transition-colors hover:border-brand-300 focus:border-brand-500 focus-ring"
                    />
                    <span class="text-[11px] text-ink-muted">
                        "Użyj co najmniej 8 znaków (maks. 128)."
                    </span>
                </div>

                <Show when=move || error_msg.get().is_some()>
                    <div
                        role="alert"
                        class="rounded-[var(--radius-control)] border border-danger-600/20 bg-danger-50 px-3.5 py-2.5 text-xs font-medium text-danger-600"
                    >
                        {move || error_msg.get().unwrap_or_default()}
                    </div>
                </Show>

                <Show when=move || success_name.get().is_some()>
                    <div
                        role="status"
                        class="flex items-start gap-2 rounded-[var(--radius-control)] border border-success-600/20 bg-success-50 px-3.5 py-2.5 text-xs font-medium text-success-600"
                    >
                        <IconCheckCircle class="h-4 w-4 shrink-0 mt-0.5"/>
                        <span>
                            {move || format!(
                                "Konto utworzone dla {}. Sesja jest aktywna. ",
                                success_name.get().unwrap_or_default()
                            )}
                            <a href="/" class="font-semibold underline hover:text-ink">
                                "Przejdź na stronę główną"
                            </a>
                        </span>
                    </div>
                </Show>

                <button
                    type="submit"
                    disabled=move || submitting.get()
                    class=compose_button_classes(ButtonVariant::Primary, ButtonSize::Lg, true, "")
                >
                    {move || if submitting.get() { "Tworzenie konta..." } else { "Załóż konto" }}
                </button>
            </form>

            <p class="mt-6 border-t border-line pt-5 text-center text-sm text-ink-secondary">
                "Masz już konto? "
                <a href="/logowanie" class="font-semibold text-brand-600 hover:text-brand-700">
                    "Zaloguj się"
                </a>
            </p>
        </AuthShell>
    }
}
