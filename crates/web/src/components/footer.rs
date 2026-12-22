//! Clean multi-column footer for the public website.

use kurs_shared::Locale;
use leptos::prelude::*;

use crate::design_system::{BrandMark, Container, IconGlobe};

const DISCOVER_LINKS: [&str; 4] = [
    "Sport i ruch",
    "Języki obce",
    "Muzyka i taniec",
    "Zajęcia dla dzieci",
];

const ORGANIZER_LINKS: [&str; 4] = [
    "Dodaj swoje zajęcia",
    "Zarządzanie grupami",
    "Obecność i zapisy",
    "Model 2% prowizji",
];

const PLATFORM_LINKS: [&str; 4] = [
    "Jak to działa",
    "Dla rodziców",
    "Bezpieczeństwo i prywatność",
    "Kontakt",
];

#[component]
pub fn Footer() -> impl IntoView {
    let locale = Locale::default();

    view! {
        <footer class="border-t border-line bg-surface">
            <Container class="py-14 lg:py-16">
                <div class="grid gap-10 lg:grid-cols-[1.5fr_repeat(3,1fr)]">
                    <div class="max-w-sm">
                        <a href="/" class="inline-flex items-center gap-2.5 focus-ring rounded-lg">
                            <BrandMark class="h-8 w-8 shrink-0"/>
                            <span class="font-display text-lg font-bold tracking-[-0.02em] text-ink">
                                "Kursingo"
                            </span>
                        </a>
                        <p class="mt-4 text-sm leading-relaxed text-ink-secondary">
                            "Nowoczesna platforma do odkrywania, rezerwowania i zarządzania zajęciami, kursami oraz warsztatami — stacjonarnie i online."
                        </p>
                        <div class="mt-5 inline-flex items-center gap-2 rounded-full border border-line bg-canvas px-3 py-1.5 text-xs font-medium text-ink-secondary">
                            <IconGlobe class="h-3.5 w-3.5 text-ink-muted"/>
                            <span>{format!("{} · PLN", locale.as_str().to_uppercase())}</span>
                        </div>
                    </div>

                    <div>
                        <h3 class="text-xs font-semibold uppercase tracking-[0.08em] text-ink">
                            "Odkrywaj"
                        </h3>
                        <ul class="mt-4 space-y-2.5 text-sm text-ink-secondary">
                            {DISCOVER_LINKS.into_iter().map(|label| view! {
                                <li>
                                    <a href="#kategorie" class="transition-colors hover:text-brand-600">
                                        {label}
                                    </a>
                                </li>
                            }).collect_view()}
                        </ul>
                    </div>

                    <div>
                        <h3 class="text-xs font-semibold uppercase tracking-[0.08em] text-ink">
                            "Dla organizatorów"
                        </h3>
                        <ul class="mt-4 space-y-2.5 text-sm text-ink-secondary">
                            {ORGANIZER_LINKS.into_iter().map(|label| view! {
                                <li>
                                    <a href="#dla-organizatorow" class="transition-colors hover:text-brand-600">
                                        {label}
                                    </a>
                                </li>
                            }).collect_view()}
                        </ul>
                    </div>

                    <div>
                        <h3 class="text-xs font-semibold uppercase tracking-[0.08em] text-ink">
                            "Platforma"
                        </h3>
                        <ul class="mt-4 space-y-2.5 text-sm text-ink-secondary">
                            {PLATFORM_LINKS.into_iter().map(|label| view! {
                                <li>
                                    <a href="#jak-to-dziala" class="transition-colors hover:text-brand-600">
                                        {label}
                                    </a>
                                </li>
                            }).collect_view()}
                        </ul>
                    </div>
                </div>

                <div class="mt-12 flex flex-col gap-3 border-t border-line pt-6 text-xs text-ink-muted sm:flex-row sm:items-center sm:justify-between">
                    <p>"© 2026 Kursingo. Wszelkie prawa zastrzeżone."</p>
                    <p>"Podgląd frontu · oferty prezentowane na stronie są danymi przykładowymi."</p>
                </div>
            </Container>
        </footer>
    }
}
