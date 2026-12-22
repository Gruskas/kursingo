//! Polish login (`/logowanie`) and registration (`/rejestracja`) pages.
//!
//! Forms use DOM `NodeRef` reads (no `prop:value` overwrite) so browser autofill,
//! password managers, and pre-hydration typing always submit the real field values.
//! Native `method="post"` actions also ensure forms work even before WASM hydrates.

use kurs_shared::auth::{
    normalize_and_validate_display_name, normalize_and_validate_email, validate_password,
};
use leptos::html;
use leptos::prelude::*;
use leptos_meta::Title;
use leptos_router::hooks::{use_navigate, use_query_map};

use crate::auth::{AuthState, use_auth};
use crate::design_system::{
    BrandMark, ButtonSize, ButtonVariant, Card, CardPadding, IconCheckCircle, IconShieldCheck,
    LinkButton, button::compose_button_classes,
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

fn map_redirect_error(code: Option<String>) -> Option<String> {
    match code.as_deref() {
        Some("invalid_credentials") => Some("Nieprawidłowy adres e-mail lub hasło.".to_string()),
        Some("email_exists") => Some("Konto z tym adresem e-mail już istnieje.".to_string()),
        Some("invalid_input") => {
            Some("Sprawdź poprawność wpisanych danych (e-mail i hasło min. 8 znaków).".to_string())
        }
        Some("server_error") => {
            Some("Wystąpił błąd serwera. Spróbuj ponownie za chwilę.".to_string())
        }
        _ => None,
    }
}

fn perform_client_logout(auth: AuthState, set_busy: WriteSignal<bool>) {
    #[cfg(target_arch = "wasm32")]
    {
        set_busy.set(true);
        leptos::task::spawn_local(async move {
            let _ = gloo_net::http::Request::post("/api/v1/auth/logout")
                .send()
                .await;
            auth.clear_session();
            set_busy.set(false);
        });
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = set_busy;
        auth.clear_session();
    }
}

#[component]
fn AlreadyLoggedInPanel(auth: AuthState) -> impl IntoView {
    let (logging_out, set_logging_out) = signal(false);

    view! {
        <div class="space-y-5 text-center">
            <div class="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full bg-success-50 text-success-600">
                <IconCheckCircle class="h-6 w-6"/>
            </div>
            <div>
                <p class="text-sm font-semibold text-ink">
                    {move || format!(
                        "Jesteś już zalogowany jako {}",
                        auth.user.get().map(|u| u.display_name).unwrap_or_default()
                    )}
                </p>
                <p class="mt-1 text-xs text-ink-secondary">
                    {move || auth.user.get().map(|u| u.email).unwrap_or_default()}
                </p>
            </div>
            <div class="flex flex-col gap-2.5">
                <LinkButton href="/" variant=ButtonVariant::Primary size=ButtonSize::Lg full_width=true>
                    "Przejdź na stronę główną"
                </LinkButton>
                <LinkButton href="/konto" variant=ButtonVariant::Secondary size=ButtonSize::Md full_width=true>
                    "Moje konto"
                </LinkButton>
                <button
                    type="button"
                    disabled=move || logging_out.get()
                    on:click=move |_| perform_client_logout(auth, set_logging_out)
                    class=compose_button_classes(ButtonVariant::Ghost, ButtonSize::Sm, true, "")
                >
                    {move || if logging_out.get() { "Wylogowywanie..." } else { "Wyloguj się i użyj innego konta" }}
                </button>
            </div>
        </div>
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
                <div class="flex w-full items-center justify-between px-4 sm:px-6 lg:px-10 xl:px-12">
                    <a href="/" class="inline-flex items-center gap-2.5 rounded-lg focus-ring">
                        <BrandMark class="h-8 w-8 shrink-0"/>
                        <span class="font-display text-lg font-bold tracking-[-0.02em] text-ink">
                            "Kursingo"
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

fn input_classes(has_error: bool, extra_padding: &str) -> String {
    let border = if has_error {
        "border-danger-600 focus:border-danger-600"
    } else {
        "border-line-strong hover:border-brand-300 focus:border-brand-500"
    };
    format!(
        "h-11 w-full rounded-[var(--radius-control)] border {border} bg-surface {extra_padding} text-sm text-ink placeholder:text-ink-muted shadow-xs transition-colors focus-ring"
    )
}

fn focus_input(input_ref: NodeRef<html::Input>) {
    #[cfg(target_arch = "wasm32")]
    {
        if let Some(el) = input_ref.get() {
            let _ = el.focus();
        }
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = input_ref;
    }
}

#[component]
pub fn LoginPage() -> impl IntoView {
    let auth = use_auth();
    let navigate = StoredValue::new(use_navigate());
    let query_map = use_query_map();

    let email_ref: NodeRef<html::Input> = NodeRef::new();
    let password_ref: NodeRef<html::Input> = NodeRef::new();

    let (show_password, set_show_password) = signal(false);
    let (submitting, set_submitting) = signal(false);
    let (email_error, set_email_error) = signal(Option::<String>::None);
    let (password_error, set_password_error) = signal(Option::<String>::None);
    let (error_msg, set_error_msg) = signal(map_redirect_error(
        query_map.get_untracked().get("error"),
    ));
    let (success_name, set_success_name) = signal(Option::<String>::None);

    let on_submit = move |ev: leptos::ev::SubmitEvent| {
        ev.prevent_default();
        set_email_error.set(None);
        set_password_error.set(None);
        set_error_msg.set(None);
        set_success_name.set(None);

        let raw_email = email_ref.get().map(|el| el.value()).unwrap_or_default();
        let password_val = password_ref.get().map(|el| el.value()).unwrap_or_default();

        let email_result = normalize_and_validate_email(&raw_email);
        let password_missing = password_val.is_empty();

        if let Err(msg) = &email_result {
            set_email_error.set(Some((*msg).to_string()));
        }
        if password_missing {
            set_password_error.set(Some("Wpisz swoje hasło.".to_string()));
        }

        let Ok(email_val) = email_result else {
            focus_input(email_ref);
            return;
        };
        if password_missing {
            focus_input(password_ref);
            return;
        }

        #[cfg(target_arch = "wasm32")]
        {
            set_submitting.set(true);
            let payload = kurs_shared::auth::LoginRequest {
                email: email_val,
                password: password_val,
            };
            leptos::task::spawn_local(async move {
                match submit_auth_json("/api/v1/auth/login", &payload).await {
                    Ok(user) => {
                        set_success_name.set(Some(user.display_name.clone()));
                        auth.set_authenticated_user(user);
                        navigate.with_value(|nav| nav("/", Default::default()));
                    }
                    Err(msg) => set_error_msg.set(Some(msg)),
                }
                set_submitting.set(false);
            });
        }

        #[cfg(not(target_arch = "wasm32"))]
        {
            let _ = (&auth, navigate, email_val, password_val);
            set_submitting.set(false);
        }
    };

    view! {
        <AuthShell
            page_title="Zaloguj się — Kursingo"
            heading="Witaj z powrotem"
            subtitle="Zaloguj się, aby zarządzać zapisami lub swoimi grupami zajęć."
        >
            <Show
                when=move || auth.is_logged_in() && success_name.get().is_none()
                fallback=move || view! {
                    <form
                        method="post"
                        action="/logowanie"
                        novalidate=true
                        on:submit=on_submit
                        class="space-y-4"
                    >
                        <div class="flex flex-col gap-1.5">
                            <label for="login-email" class="text-xs font-medium text-ink-secondary">
                                "Adres e-mail"
                            </label>
                            <input
                                node_ref=email_ref
                                id="login-email"
                                name="email"
                                type="email"
                                inputmode="email"
                                autocomplete="email"
                                aria-required="true"
                                aria-invalid=move || if email_error.get().is_some() { "true" } else { "false" }
                                aria-describedby=move || email_error.get().map(|_| "login-email-error")
                                on:input=move |_| {
                                    set_email_error.set(None);
                                    set_error_msg.set(None);
                                }
                                placeholder="anna@example.pl"
                                class=move || input_classes(email_error.get().is_some(), "px-3.5")
                            />
                            <Show when=move || email_error.get().is_some()>
                                <p id="login-email-error" role="alert" class="text-xs font-medium text-danger-600">
                                    {move || email_error.get().unwrap_or_default()}
                                </p>
                            </Show>
                        </div>

                        <div class="flex flex-col gap-1.5">
                            <label for="login-password" class="text-xs font-medium text-ink-secondary">
                                "Hasło"
                            </label>
                            <div class="relative">
                                <input
                                    node_ref=password_ref
                                    id="login-password"
                                    name="password"
                                    type=move || if show_password.get() { "text" } else { "password" }
                                    autocomplete="current-password"
                                    aria-required="true"
                                    aria-invalid=move || if password_error.get().is_some() { "true" } else { "false" }
                                    aria-describedby=move || password_error.get().map(|_| "login-password-error")
                                    on:input=move |_| {
                                        set_password_error.set(None);
                                        set_error_msg.set(None);
                                    }
                                    placeholder="Minimum 8 znaków"
                                    class=move || input_classes(password_error.get().is_some(), "pl-3.5 pr-16")
                                />
                                <button
                                    type="button"
                                    on:click=move |_| set_show_password.update(|v| *v = !*v)
                                    class="absolute right-2 top-1/2 -translate-y-1/2 rounded px-2 py-1 text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer focus-ring"
                                >
                                    {move || if show_password.get() { "Ukryj" } else { "Pokaż" }}
                                </button>
                            </div>
                            <Show when=move || password_error.get().is_some()>
                                <p id="login-password-error" role="alert" class="text-xs font-medium text-danger-600">
                                    {move || password_error.get().unwrap_or_default()}
                                </p>
                            </Show>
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
                }
            >
                <AlreadyLoggedInPanel auth=auth/>
            </Show>
        </AuthShell>
    }
}

#[component]
pub fn RegisterPage() -> impl IntoView {
    let auth = use_auth();
    let navigate = StoredValue::new(use_navigate());
    let query_map = use_query_map();

    let name_ref: NodeRef<html::Input> = NodeRef::new();
    let email_ref: NodeRef<html::Input> = NodeRef::new();
    let password_ref: NodeRef<html::Input> = NodeRef::new();

    let (show_password, set_show_password) = signal(false);
    let (submitting, set_submitting) = signal(false);
    let (name_error, set_name_error) = signal(Option::<String>::None);
    let (email_error, set_email_error) = signal(Option::<String>::None);
    let (password_error, set_password_error) = signal(Option::<String>::None);
    let (error_msg, set_error_msg) = signal(map_redirect_error(
        query_map.get_untracked().get("error"),
    ));
    let (success_name, set_success_name) = signal(Option::<String>::None);

    let on_submit = move |ev: leptos::ev::SubmitEvent| {
        ev.prevent_default();
        set_name_error.set(None);
        set_email_error.set(None);
        set_password_error.set(None);
        set_error_msg.set(None);
        set_success_name.set(None);

        let raw_name = name_ref.get().map(|el| el.value()).unwrap_or_default();
        let raw_email = email_ref.get().map(|el| el.value()).unwrap_or_default();
        let password_val = password_ref.get().map(|el| el.value()).unwrap_or_default();

        let name_result = normalize_and_validate_display_name(&raw_name);
        let email_result = normalize_and_validate_email(&raw_email);
        let password_result = validate_password(&password_val);

        if let Err(msg) = &name_result {
            set_name_error.set(Some((*msg).to_string()));
        }
        if let Err(msg) = &email_result {
            set_email_error.set(Some((*msg).to_string()));
        }
        if let Err(msg) = &password_result {
            set_password_error.set(Some((*msg).to_string()));
        }

        let Ok(name_val) = name_result else {
            focus_input(name_ref);
            return;
        };
        let Ok(email_val) = email_result else {
            focus_input(email_ref);
            return;
        };
        if password_result.is_err() {
            focus_input(password_ref);
            return;
        }

        #[cfg(target_arch = "wasm32")]
        {
            set_submitting.set(true);
            let payload = kurs_shared::auth::RegisterRequest {
                email: email_val,
                password: password_val,
                display_name: name_val,
            };
            leptos::task::spawn_local(async move {
                match submit_auth_json("/api/v1/auth/register", &payload).await {
                    Ok(user) => {
                        set_success_name.set(Some(user.display_name.clone()));
                        auth.set_authenticated_user(user);
                        navigate.with_value(|nav| nav("/", Default::default()));
                    }
                    Err(msg) => set_error_msg.set(Some(msg)),
                }
                set_submitting.set(false);
            });
        }

        #[cfg(not(target_arch = "wasm32"))]
        {
            let _ = (&auth, navigate, name_val, email_val, password_val);
            set_submitting.set(false);
        }
    };

    view! {
        <AuthShell
            page_title="Załóż konto — Kursingo"
            heading="Utwórz darmowe konto"
            subtitle="Zakładasz konto klienta do zapisów na zajęcia. Konto organizatora możesz utworzyć później w swoim profilu."
        >
            <Show
                when=move || auth.is_logged_in() && success_name.get().is_none()
                fallback=move || view! {
                    <form
                        method="post"
                        action="/rejestracja"
                        novalidate=true
                        on:submit=on_submit
                        class="space-y-4"
                    >
                        <div class="flex flex-col gap-1.5">
                            <label for="register-name" class="text-xs font-medium text-ink-secondary">
                                "Imię i nazwisko"
                            </label>
                            <input
                                node_ref=name_ref
                                id="register-name"
                                name="display_name"
                                type="text"
                                autocomplete="name"
                                aria-required="true"
                                aria-invalid=move || if name_error.get().is_some() { "true" } else { "false" }
                                aria-describedby=move || name_error.get().map(|_| "register-name-error")
                                on:input=move |_| {
                                    set_name_error.set(None);
                                    set_error_msg.set(None);
                                }
                                placeholder="np. Anna Kowalska"
                                class=move || input_classes(name_error.get().is_some(), "px-3.5")
                            />
                            <Show when=move || name_error.get().is_some()>
                                <p id="register-name-error" role="alert" class="text-xs font-medium text-danger-600">
                                    {move || name_error.get().unwrap_or_default()}
                                </p>
                            </Show>
                        </div>

                        <div class="flex flex-col gap-1.5">
                            <label for="register-email" class="text-xs font-medium text-ink-secondary">
                                "Adres e-mail"
                            </label>
                            <input
                                node_ref=email_ref
                                id="register-email"
                                name="email"
                                type="email"
                                inputmode="email"
                                autocomplete="email"
                                aria-required="true"
                                aria-invalid=move || if email_error.get().is_some() { "true" } else { "false" }
                                aria-describedby=move || email_error.get().map(|_| "register-email-error")
                                on:input=move |_| {
                                    set_email_error.set(None);
                                    set_error_msg.set(None);
                                }
                                placeholder="anna@example.pl"
                                class=move || input_classes(email_error.get().is_some(), "px-3.5")
                            />
                            <Show when=move || email_error.get().is_some()>
                                <p id="register-email-error" role="alert" class="text-xs font-medium text-danger-600">
                                    {move || email_error.get().unwrap_or_default()}
                                </p>
                            </Show>
                        </div>

                        <div class="flex flex-col gap-1.5">
                            <label for="register-password" class="text-xs font-medium text-ink-secondary">
                                "Hasło"
                            </label>
                            <div class="relative">
                                <input
                                    node_ref=password_ref
                                    id="register-password"
                                    name="password"
                                    type=move || if show_password.get() { "text" } else { "password" }
                                    autocomplete="new-password"
                                    aria-required="true"
                                    aria-invalid=move || if password_error.get().is_some() { "true" } else { "false" }
                                    aria-describedby=move || password_error.get().map(|_| "register-password-error")
                                    on:input=move |_| {
                                        set_password_error.set(None);
                                        set_error_msg.set(None);
                                    }
                                    placeholder="Minimum 8 znaków"
                                    class=move || input_classes(password_error.get().is_some(), "pl-3.5 pr-16")
                                />
                                <button
                                    type="button"
                                    on:click=move |_| set_show_password.update(|v| *v = !*v)
                                    class="absolute right-2 top-1/2 -translate-y-1/2 rounded px-2 py-1 text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer focus-ring"
                                >
                                    {move || if show_password.get() { "Ukryj" } else { "Pokaż" }}
                                </button>
                            </div>
                            <Show when=move || password_error.get().is_some()>
                                <p id="register-password-error" role="alert" class="text-xs font-medium text-danger-600">
                                    {move || password_error.get().unwrap_or_default()}
                                </p>
                            </Show>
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
                }
            >
                <AlreadyLoggedInPanel auth=auth/>
            </Show>
        </AuthShell>
    }
}

