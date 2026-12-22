//! Hero section with primary marketplace search bar and quick category chips.

use leptos::prelude::*;
use leptos_router::hooks::use_navigate;

use crate::auth::use_auth;
use crate::data::api::encode_query;
use crate::design_system::{
    Badge, BadgeTone, Button, ButtonSize, ButtonVariant, Container, IconChevronDown, IconGrid,
    IconMapPin, IconSearch, IconSparkles,
};

const QUICK_TAGS: [&str; 6] = [
    "Tenis",
    "Język angielski",
    "Ceramika",
    "Pianino",
    "Taniec",
    "Dla dzieci",
];

/// Builds the search-results URL shared by the hero form and quick category tags.
fn search_href(q: &str, city: &str, category: &str) -> String {
    let mut params: Vec<(&str, String)> = Vec::new();

    let q = q.trim();
    if !q.is_empty() {
        params.push(("q", q.to_string()));
    }

    let city = city.trim();
    if !city.is_empty() {
        params.push(("city", city.to_string()));
    }

    if !category.is_empty() {
        params.push(("category", category.to_string()));
    }

    if params.is_empty() {
        "/szukaj".to_string()
    } else {
        format!("/szukaj?{}", encode_query(&params))
    }
}

#[component]
pub fn HeroSection() -> impl IntoView {
    let auth = use_auth();
    let navigate = StoredValue::new(use_navigate());
    let (query, set_query) = signal(String::new());
    let (location, set_location) = signal(String::new());
    let (category, set_category) = signal(String::new());

    let go_to_results = move |q: String, city: String, cat: String| {
        let href = search_href(&q, &city, &cat);
        navigate.with_value(|navigate| navigate(&href, Default::default()));
    };

    let on_submit = move |ev: leptos::ev::SubmitEvent| {
        ev.prevent_default();
        go_to_results(
            query.get_untracked(),
            location.get_untracked(),
            category.get_untracked(),
        );
    };

    view! {
        <section
            id="wyszukiwarka"
            class="home-section-surface relative overflow-hidden border-b border-line bg-surface"
        >
            <div
                aria-hidden="true"
                class="pointer-events-none absolute inset-x-0 top-0 h-[30rem] bg-[radial-gradient(ellipse_75%_55%_at_50%_0%,rgba(109,74,255,0.12),transparent_72%)] dark:bg-[radial-gradient(ellipse_75%_55%_at_50%_0%,rgba(120,88,255,0.22),transparent_72%)]"
            />

            <Container class="relative py-16 sm:py-20 lg:py-24">
                <div class="mx-auto max-w-4xl text-center">
                    <Badge tone=BadgeTone::Brand>
                        <IconSparkles class="h-3.5 w-3.5"/>
                        "Zajęcia, kursy i warsztaty w jednym miejscu"
                    </Badge>

                    <h1 class="mt-5 font-display text-[2.25rem] font-bold leading-[1.1] tracking-[-0.03em] text-ink sm:text-5xl lg:text-[3.5rem]">
                        "Odkrywaj zajęcia, które "
                        <span class="text-brand-500">"rozwijają pasje"</span>
                    </h1>

                    <p class="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-ink-secondary sm:text-lg">
                        "Znajdź sprawdzone lekcje, kursy językowe, sport, muzykę i warsztaty dla siebie lub dziecka — stacjonarnie w Twoim mieście albo online."
                    </p>

                    <Show when=move || !auth.is_logged_in()>
                        <div class="mt-7 flex justify-center">
                            <a
                                href="/logowanie"
                                class="inline-flex h-12 items-center justify-center rounded-full bg-brand-500 px-6 text-base font-semibold text-white shadow-card transition-all duration-150 ease-out hover:bg-brand-600 dark:hover:bg-[#896dff] active:bg-brand-700 dark:active:bg-[#6645f5] focus-ring"
                            >
                                "Zaloguj się"
                            </a>
                        </div>
                    </Show>
                </div>

                <form
                    on:submit=on_submit
                    class="mx-auto mt-9 max-w-5xl rounded-[var(--radius-panel)] border border-line bg-surface p-2.5 shadow-popover sm:p-3"
                >
                    <div class="grid gap-2 md:grid-cols-[1.25fr_0.95fr_1.15fr_auto] md:items-center md:gap-0">
                        <div class="relative flex items-center md:border-r md:border-line md:pr-2">
                            <span class="pointer-events-none absolute left-3 text-ink-muted flex items-center">
                                <IconSearch class="h-4 w-4"/>
                            </span>
                            <label for="hero-query" class="sr-only">"Czego szukasz?"</label>
                            <input
                                id="hero-query"
                                type="text"
                                placeholder="Czego szukasz? np. tenis, pianino"
                                prop:value=move || query.get()
                                on:input=move |ev| set_query.set(event_target_value(&ev))
                                class="h-12 w-full rounded-[var(--radius-control)] bg-transparent pl-9 pr-3 text-sm text-ink placeholder:text-ink-muted focus:bg-surface-subtle/60 focus-ring"
                            />
                        </div>

                        <div class="relative flex items-center md:border-r md:border-line md:px-2">
                            <span class="pointer-events-none absolute left-3 md:left-5 text-ink-muted flex items-center">
                                <IconMapPin class="h-4 w-4"/>
                            </span>
                            <label for="hero-location" class="sr-only">"Lokalizacja"</label>
                            <input
                                id="hero-location"
                                type="text"
                                placeholder="Miasto lub online"
                                prop:value=move || location.get()
                                on:input=move |ev| set_location.set(event_target_value(&ev))
                                class="h-12 w-full rounded-[var(--radius-control)] bg-transparent pl-9 pr-3 text-sm text-ink placeholder:text-ink-muted focus:bg-surface-subtle/60 focus-ring"
                            />
                        </div>

                        <div class="relative flex items-center md:px-2">
                            <span class="pointer-events-none absolute left-3 md:left-5 text-ink-muted flex items-center">
                                <IconGrid class="h-4 w-4"/>
                            </span>
                            <label for="hero-category" class="sr-only">"Kategoria"</label>
                            <select
                                id="hero-category"
                                prop:value=move || category.get()
                                on:change=move |ev| set_category.set(event_target_value(&ev))
                                class="h-12 w-full appearance-none rounded-[var(--radius-control)] bg-transparent pl-9 pr-8 text-sm leading-normal text-ink truncate focus:bg-surface-subtle/60 focus-ring cursor-pointer"
                            >
                                <option value="">"Wszystkie kategorie"</option>
                                <option value="sport">"Sport i ruch"</option>
                                <option value="languages">"Języki obce"</option>
                                <option value="music">"Muzyka"</option>
                                <option value="dance">"Taniec"</option>
                                <option value="art">"Sztuka i rękodzieło"</option>
                                <option value="coding">"Technologia i nauka"</option>
                                <option value="cooking">"Warsztaty kulinarne"</option>
                                <option value="kids">"Dla dzieci i młodzieży"</option>
                            </select>
                            <span class="pointer-events-none absolute right-2.5 md:right-4 text-ink-muted flex items-center">
                                <IconChevronDown class="h-4 w-4"/>
                            </span>
                        </div>

                        <div class="md:pl-2">
                            <Button
                                r#type="submit"
                                variant=ButtonVariant::Primary
                                size=ButtonSize::Lg
                                full_width=true
                            >
                                "Szukaj"
                            </Button>
                        </div>
                    </div>
                </form>

                <div class="mx-auto mt-5 flex max-w-4xl flex-wrap items-center justify-center gap-2">
                    <span class="mr-1 text-xs font-medium text-ink-muted">"Popularne:"</span>
                    {QUICK_TAGS.into_iter().map(|tag| view! {
                        <button
                            type="button"
                            on:click=move |_| {
                                set_query.set(tag.to_string());
                                go_to_results(
                                    tag.to_string(),
                                    location.get_untracked(),
                                    category.get_untracked(),
                                );
                            }
                            class="rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 cursor-pointer focus-ring"
                        >
                            {tag}
                        </button>
                    }).collect_view()}
                </div>

                <dl class="mx-auto mt-14 grid max-w-4xl grid-cols-2 gap-6 border-t border-line pt-8 text-center sm:grid-cols-3">
                    <div>
                        <dt class="text-xs font-medium text-ink-muted">"Kategorii zajęć"</dt>
                        <dd class="mt-1 font-display text-2xl font-bold tracking-tight text-ink tabular-nums">"8 głównych"</dd>
                    </div>
                    <div>
                        <dt class="text-xs font-medium text-ink-muted">"Model dla organizatorów"</dt>
                        <dd class="mt-1 font-display text-2xl font-bold tracking-tight text-ink tabular-nums">"2% prowizji"</dd>
                    </div>
                    <div class="col-span-2 sm:col-span-1">
                        <dt class="text-xs font-medium text-ink-muted">"Forma udziału"</dt>
                        <dd class="mt-1 font-display text-2xl font-bold tracking-tight text-ink">"Stacjonarnie i online"</dd>
                    </div>
                </dl>
            </Container>
        </section>
    }
}
