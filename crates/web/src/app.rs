//! Root Leptos application, HTML document shell, and router.

use kurs_shared::Locale;
use leptos::prelude::*;
use leptos_meta::{MetaTags, Stylesheet, Title, provide_meta_context};
use leptos_router::{
    ParamSegment, StaticSegment,
    components::{Route, Router, Routes},
};

use crate::auth::provide_auth_context;
use crate::design_system::{ButtonSize, ButtonVariant, LinkButton};
use crate::i18n;
use crate::pages::account::AccountPage;
use crate::pages::activity_detail::ActivityDetailPage;
use crate::pages::auth::{LoginPage, RegisterPage};
use crate::pages::chat::ChatPage;
use crate::pages::home::HomePage;
use crate::pages::organizer::OrganizerPage;
use crate::pages::search::SearchPage;
use crate::parallax::PARALLAX_BOOTSTRAP_SCRIPT;
use crate::theme::{THEME_BOOTSTRAP_SCRIPT, provide_theme_context};

/// Renders the full HTML document shell used for SSR responses.
pub fn shell(options: LeptosOptions) -> impl IntoView {
    let locale = Locale::default();
    view! {
        <!DOCTYPE html>
        <html lang=locale.as_str()>
            <head>
                <meta charset="utf-8"/>
                <meta name="viewport" content="width=device-width, initial-scale=1"/>
                <meta name="description" content=i18n::site_description(locale)/>
                <link rel="icon" type="image/svg+xml" href="/favicon.svg"/>
                <script inner_html=THEME_BOOTSTRAP_SCRIPT></script>
                <script inner_html=PARALLAX_BOOTSTRAP_SCRIPT></script>
                <link rel="preconnect" href="https://fonts.googleapis.com"/>
                <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin=""/>
                <link
                    href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@600;700&display=swap"
                    rel="stylesheet"
                />
                <AutoReload options=options.clone()/>
                <HydrationScripts options/>
                <MetaTags/>
            </head>
            <body class="bg-canvas text-ink antialiased">
                <App/>
            </body>
        </html>
    }
}

/// Root reactive application component.
#[component]
pub fn App() -> impl IntoView {
    provide_meta_context();
    provide_auth_context();
    provide_theme_context();
    let locale = Locale::default();

    view! {
        <Stylesheet id="leptos" href="/pkg/kurs.css"/>
        <Title text=i18n::site_title(locale)/>

        <Router>
            <Routes fallback=NotFoundPage>
                <Route path=StaticSegment("") view=HomePage/>
                <Route path=StaticSegment("logowanie") view=LoginPage/>
                <Route path=StaticSegment("rejestracja") view=RegisterPage/>
                <Route path=StaticSegment("konto") view=AccountPage/>
                <Route path=StaticSegment("wiadomosci") view=ChatPage/>
                <Route path=StaticSegment("szukaj") view=SearchPage/>
                <Route path=StaticSegment("organizer") view=OrganizerPage/>
                <Route
                    path=(StaticSegment("zajecia"), ParamSegment("slug"))
                    view=ActivityDetailPage
                />
            </Routes>
        </Router>
    }
}

#[component]
fn NotFoundPage() -> impl IntoView {
    let locale = Locale::default();

    view! {
        <main class="min-h-screen flex items-center justify-center px-6">
            <div class="text-center max-w-md">
                <p class="text-sm font-semibold text-brand-500">"404"</p>
                <h1 class="mt-2 font-display text-2xl font-semibold tracking-tight text-ink">
                    {i18n::not_found_title(locale)}
                </h1>
                <p class="mt-2 text-sm text-ink-secondary">
                    {i18n::not_found_body(locale)}
                </p>
                <div class="mt-6 flex justify-center">
                    <LinkButton href="/" variant=ButtonVariant::Primary size=ButtonSize::Md>
                        {i18n::back_to_home(locale)}
                    </LinkButton>
                </div>
            </div>
        </main>
    }
}
