//! Public search results page (`/szukaj`).
//!
//! The URL query string is the single source of truth for every filter. Filter
//! submissions and pagination navigate to a new `/szukaj?...` URL; an effect keeps
//! the form in sync with it and re-fetches `GET /api/v1/activities` whenever the
//! query changes. SSR renders a loading placeholder — data loads after hydration.

use kurs_shared::marketplace::ActivityListResponse;
use leptos::prelude::*;
use leptos_meta::Title;
use leptos_router::hooks::{use_navigate, use_query_map};
use leptos_router::params::ParamsMap;

use crate::components::footer::Footer;
use crate::components::live_activity_card::LiveActivityCard;
use crate::components::navbar::Navbar;
use crate::data::api::encode_query;
#[cfg(target_arch = "wasm32")]
use crate::data::api::get_json;
use crate::design_system::{
    Badge, BadgeTone, Button, ButtonSize, ButtonVariant, Card, CardPadding, Container, IconMapPin,
    IconSearch, LinkButton, button::compose_button_classes,
};

#[cfg(target_arch = "wasm32")]
const PER_PAGE: u32 = 12;

const CATEGORIES: [(&str, &str); 8] = [
    ("sport", "Sport i ruch"),
    ("languages", "Języki obce"),
    ("music", "Muzyka"),
    ("dance", "Taniec"),
    ("art", "Sztuka i rękodzieło"),
    ("coding", "Technologia i nauka"),
    ("cooking", "Warsztaty kulinarne"),
    ("kids", "Dla dzieci i młodzieży"),
];

const SORT_OPTIONS: [(&str, &str); 4] = [
    ("featured", "Polecane"),
    ("newest", "Najnowsze"),
    ("price_asc", "Cena: od najniższej"),
    ("price_desc", "Cena: od najwyższej"),
];

const DEFAULT_SORT: &str = "featured";

/// Validated filter selection round-tripped through the URL query string.
#[derive(Clone, PartialEq, Eq)]
struct Filters {
    q: String,
    city: String,
    category: String,
    sort: String,
    age: Option<i16>,
}

impl Filters {
    fn from_params(params: &ParamsMap) -> Self {
        let sort = params
            .get("sort")
            .filter(|sort| {
                SORT_OPTIONS
                    .iter()
                    .any(|(slug, _)| *slug == sort.as_str())
            })
            .unwrap_or_else(|| DEFAULT_SORT.to_string());

        Self {
            q: params.get("q").unwrap_or_default(),
            city: params.get("city").unwrap_or_default(),
            category: params.get("category").unwrap_or_default(),
            sort,
            age: params
                .get("age")
                .and_then(|age| age.parse::<i16>().ok())
                .filter(|age| (0..=120).contains(age)),
        }
    }

    fn pairs(&self) -> Vec<(&'static str, String)> {
        let mut pairs: Vec<(&'static str, String)> = Vec::new();

        let q = self.q.trim();
        if !q.is_empty() {
            pairs.push(("q", q.to_string()));
        }

        let city = self.city.trim();
        if !city.is_empty() {
            pairs.push(("city", city.to_string()));
        }

        if !self.category.is_empty() {
            pairs.push(("category", self.category.clone()));
        }

        if self.sort != DEFAULT_SORT {
            pairs.push(("sort", self.sort.clone()));
        }

        if let Some(age) = self.age {
            pairs.push(("age", age.to_string()));
        }

        pairs
    }

    fn href(&self, page: u32) -> String {
        let mut pairs = self.pairs();
        if page > 1 {
            pairs.push(("page", page.to_string()));
        }

        if pairs.is_empty() {
            "/szukaj".to_string()
        } else {
            format!("/szukaj?{}", encode_query(&pairs))
        }
    }

    #[cfg(target_arch = "wasm32")]
    fn api_url(&self, page: u32) -> String {
        let mut pairs = self.pairs();
        if page > 1 {
            pairs.push(("page", page.to_string()));
        }
        pairs.push(("per_page", PER_PAGE.to_string()));

        format!("/api/v1/activities?{}", encode_query(&pairs))
    }
}

#[cfg(target_arch = "wasm32")]
fn page_from_params(params: &ParamsMap) -> u32 {
    params
        .get("page")
        .and_then(|page| page.parse::<u32>().ok())
        .filter(|page| *page > 0)
        .unwrap_or(1)
}

fn results_count_label(total: i64) -> String {
    match total {
        1 => "1 zajęcie".to_string(),
        n if (2..=4).contains(&(n % 10)) && !(12..=14).contains(&(n % 100)) => {
            format!("{n} zajęcia")
        }
        n => format!("{n} zajęć"),
    }
}

#[component]
pub fn SearchPage() -> impl IntoView {
    let query_map = use_query_map();
    let navigate = StoredValue::new(use_navigate());

    let initial = Filters::from_params(&query_map.get_untracked());
    let (query, set_query) = signal(initial.q);
    let (city, set_city) = signal(initial.city);
    let (category, set_category) = signal(initial.category);
    let (sort, set_sort) = signal(initial.sort);

    let items = RwSignal::new(Option::<ActivityListResponse>::None);
    let load_error = RwSignal::new(Option::<String>::None);
    let loading = RwSignal::new(true);
    let reload = RwSignal::new(0u32);
    #[cfg(target_arch = "wasm32")]
    let request_seq = RwSignal::new(0u32);

    // The URL is the source of truth: keep the form inputs in sync with it.
    Effect::new(move |_| {
        let filters = Filters::from_params(&query_map.get());
        set_query.set(filters.q);
        set_city.set(filters.city);
        set_category.set(filters.category);
        set_sort.set(filters.sort);
    });

    #[cfg(target_arch = "wasm32")]
    Effect::new(move |_| {
        let params = query_map.get();
        let page = page_from_params(&params);
        let filters = Filters::from_params(&params);
        let _ = reload.get();

        let seq = request_seq.get_untracked() + 1;
        request_seq.set(seq);
        let url = filters.api_url(page);
        loading.set(true);
        load_error.set(None);

        leptos::task::spawn_local(async move {
            let result = get_json::<ActivityListResponse>(&url).await;
            if request_seq.get_untracked() == seq {
                match result {
                    Ok(payload) => {
                        items.set(Some(payload));
                        load_error.set(None);
                    }
                    Err(message) => {
                        items.set(None);
                        load_error.set(Some(message));
                    }
                }
                loading.set(false);
            }
        });
    });

    let current_filters = move || Filters {
        q: query.get_untracked().trim().to_string(),
        city: city.get_untracked().trim().to_string(),
        category: category.get_untracked(),
        sort: sort.get_untracked(),
        age: Filters::from_params(&query_map.get_untracked()).age,
    };

    let navigate_to = move |href: String| {
        navigate.with_value(|navigate| navigate(&href, Default::default()));
    };

    let on_submit = move |ev: leptos::ev::SubmitEvent| {
        ev.prevent_default();
        let filters = current_filters();
        navigate_to(filters.href(1));
    };

    let on_category_change = move |ev: leptos::ev::Event| {
        let value = event_target_value(&ev);
        set_category.set(value.clone());
        let mut filters = current_filters();
        filters.category = value;
        navigate_to(filters.href(1));
    };

    let on_sort_change = move |ev: leptos::ev::Event| {
        let value = event_target_value(&ev);
        set_sort.set(value.clone());
        let mut filters = current_filters();
        filters.sort = value;
        navigate_to(filters.href(1));
    };

    let go_to_page = move |page: u32| {
        let filters = Filters::from_params(&query_map.get_untracked());
        navigate_to(filters.href(page));
    };

    view! {
        <Title text="Zajęcia i warsztaty — Kursingo"/>
        <div class="min-h-screen flex flex-col bg-canvas">
            <Navbar/>
            <main class="flex-1">
                <section class="border-b border-line bg-surface">
                    <Container class="py-10 sm:py-12">
                        <div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                            <div>
                                <p class="text-xs font-semibold uppercase tracking-[0.08em] text-brand-600">
                                    "Wyszukiwarka"
                                </p>
                                <h1 class="mt-2 font-display text-2xl font-bold tracking-[-0.02em] text-ink sm:text-3xl">
                                    "Zajęcia, kursy i warsztaty"
                                </h1>
                            </div>
                            <p class="text-sm font-medium text-ink-secondary" aria-live="polite">
                                {move || {
                                    if loading.get() {
                                        return "Pobieranie wyników...".to_string();
                                    }
                                    if load_error.get().is_some() {
                                        return "Nie udało się pobrać wyników.".to_string();
                                    }
                                    items
                                        .get()
                                        .map(|payload| results_count_label(payload.total))
                                        .unwrap_or_default()
                                }}
                            </p>
                        </div>

                        <form
                            on:submit=on_submit
                            role="search"
                            class="mt-6 rounded-[var(--radius-panel)] border border-line bg-surface p-3 shadow-card"
                        >
                            <div class="grid gap-2 lg:grid-cols-[1.5fr_1fr_1fr_1fr_auto] lg:items-center">
                                <div class="relative flex items-center">
                                    <span class="pointer-events-none absolute left-3 flex items-center text-ink-muted">
                                        <IconSearch class="h-4 w-4"/>
                                    </span>
                                    <label for="search-q" class="sr-only">"Szukana fraza"</label>
                                    <input
                                        id="search-q"
                                        type="search"
                                        placeholder="Czego szukasz? np. tenis, pianino"
                                        prop:value=move || query.get()
                                        on:input=move |ev| set_query.set(event_target_value(&ev))
                                        class="h-11 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-ink-muted focus:border-brand-500 focus-ring"
                                    />
                                </div>

                                <div class="relative flex items-center">
                                    <span class="pointer-events-none absolute left-3 flex items-center text-ink-muted">
                                        <IconMapPin class="h-4 w-4"/>
                                    </span>
                                    <label for="search-city" class="sr-only">"Miasto"</label>
                                    <input
                                        id="search-city"
                                        type="text"
                                        list="search-cities"
                                        placeholder="Miasto lub online"
                                        prop:value=move || city.get()
                                        on:input=move |ev| set_city.set(event_target_value(&ev))
                                        class="h-11 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-ink-muted focus:border-brand-500 focus-ring"
                                    />
                                </div>

                                <div class="relative flex items-center">
                                    <label for="search-category" class="sr-only">"Kategoria"</label>
                                    <select
                                        id="search-category"
                                        prop:value=move || category.get()
                                        on:change=on_category_change
                                        class="h-11 w-full cursor-pointer appearance-none rounded-[var(--radius-control)] border border-line-strong bg-surface px-3.5 pr-8 text-sm text-ink shadow-xs focus:border-brand-500 focus-ring"
                                    >
                                        <option value="">"Wszystkie kategorie"</option>
                                        {CATEGORIES
                                            .into_iter()
                                            .map(|(slug, label)| view! { <option value=slug>{label}</option> })
                                            .collect_view()}
                                    </select>
                                </div>

                                <div class="relative flex items-center">
                                    <label for="search-sort" class="sr-only">"Sortowanie"</label>
                                    <select
                                        id="search-sort"
                                        prop:value=move || sort.get()
                                        on:change=on_sort_change
                                        class="h-11 w-full cursor-pointer appearance-none rounded-[var(--radius-control)] border border-line-strong bg-surface px-3.5 pr-8 text-sm text-ink shadow-xs focus:border-brand-500 focus-ring"
                                    >
                                        {SORT_OPTIONS
                                            .into_iter()
                                            .map(|(slug, label)| view! { <option value=slug>{label}</option> })
                                            .collect_view()}
                                    </select>
                                </div>

                                <div class="lg:pl-1">
                                    <Button
                                        r#type="submit"
                                        variant=ButtonVariant::Primary
                                        size=ButtonSize::Md
                                        full_width=true
                                    >
                                        "Szukaj"
                                    </Button>
                                </div>
                            </div>
                        </form>

                        <datalist id="search-cities">
                            {move || {
                                let cities = items
                                    .get()
                                    .map(|payload| payload.available_cities)
                                    .unwrap_or_default();
                                cities
                                    .into_iter()
                                    .map(|city| view! { <option value=city></option> })
                                    .collect_view()
                            }}
                        </datalist>

                        {move || {
                            Filters::from_params(&query_map.get()).age.map(|age| view! {
                                <div class="mt-3 flex flex-wrap items-center gap-2">
                                    <Badge tone=BadgeTone::Outline>
                                        {format!("Filtr wieku: {age} lat")}
                                    </Badge>
                                </div>
                            })
                        }}
                    </Container>
                </section>

                <Container class="py-10">
                    {move || {
                        if loading.get() {
                            return view! {
                                <div class="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                                    {(0..6)
                                        .map(|_| view! {
                                            <div class="h-[26rem] animate-pulse rounded-[var(--radius-card)] border border-line bg-surface-subtle"></div>
                                        })
                                        .collect_view()}
                                </div>
                            }
                            .into_any();
                        }

                        if let Some(message) = load_error.get() {
                            return view! {
                                <Card padding=CardPadding::Lg class="text-center">
                                    <p class="font-display text-lg font-semibold text-ink">
                                        "Nie udało się pobrać wyników"
                                    </p>
                                    <p class="mt-2 text-sm text-ink-secondary">{message}</p>
                                    <div class="mt-5 flex flex-col items-center justify-center gap-2.5 sm:flex-row">
                                        <button
                                            type="button"
                                            on:click=move |_| reload.update(|count| *count += 1)
                                            class=compose_button_classes(ButtonVariant::Primary, ButtonSize::Md, false, "")
                                        >
                                            "Spróbuj ponownie"
                                        </button>
                                        <LinkButton
                                            href="/szukaj"
                                            variant=ButtonVariant::Secondary
                                            size=ButtonSize::Md
                                        >
                                            "Wyczyść filtry"
                                        </LinkButton>
                                    </div>
                                </Card>
                            }
                            .into_any();
                        }

                        let Some(payload) = items.get() else {
                            return ().into_any();
                        };

                        let total = payload.total;
                        let page = payload.page;
                        let total_pages = payload.total_pages;

                        if payload.items.is_empty() {
                            return view! {
                                <Card padding=CardPadding::Lg class="text-center">
                                    <p class="font-display text-lg font-semibold text-ink">
                                        "Brak wyników"
                                    </p>
                                    <p class="mt-2 text-sm text-ink-secondary">
                                        "Nie znaleźliśmy zajęć dla podanych kryteriów. Spróbuj zmienić frazę, miasto lub kategorię."
                                    </p>
                                    <div class="mt-5 flex justify-center">
                                        <LinkButton
                                            href="/szukaj"
                                            variant=ButtonVariant::Primary
                                            size=ButtonSize::Md
                                        >
                                            "Wyczyść filtry"
                                        </LinkButton>
                                    </div>
                                </Card>
                            }
                            .into_any();
                        }

                        view! {
                            <div>
                                <p class="text-xs font-medium uppercase tracking-[0.08em] text-ink-muted">
                                    {format!("Znaleziono {total} · strona {page} z {total_pages}")}
                                </p>

                                <div class="mt-4 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                                    {payload
                                        .items
                                        .into_iter()
                                        .map(|item| view! { <LiveActivityCard activity=item/> })
                                        .collect_view()}
                                </div>

                                {(total_pages > 1).then(|| view! {
                                    <nav
                                        aria-label="Paginacja wyników"
                                        class="mt-10 flex flex-wrap items-center justify-center gap-3"
                                    >
                                        <button
                                            type="button"
                                            disabled=page <= 1
                                            on:click=move |_| go_to_page(page.saturating_sub(1))
                                            class=compose_button_classes(ButtonVariant::Secondary, ButtonSize::Md, false, "")
                                        >
                                            "Poprzednia"
                                        </button>
                                        <span class="text-sm font-medium text-ink-secondary tabular-nums">
                                            {format!("Strona {page} z {total_pages}")}
                                        </span>
                                        <button
                                            type="button"
                                            disabled=page >= total_pages
                                            on:click=move |_| go_to_page(page + 1)
                                            class=compose_button_classes(ButtonVariant::Secondary, ButtonSize::Md, false, "")
                                        >
                                            "Następna"
                                        </button>
                                    </nav>
                                })}
                            </div>
                        }
                        .into_any()
                    }}
                </Container>
            </main>
            <Footer/>
        </div>
    }
}
