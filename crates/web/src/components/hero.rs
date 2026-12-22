//! Hero section with primary marketplace search bar and quick category chips.

use kurs_shared::marketplace::{ActivityListResponse, ActivitySummary, format_price_minor};
use leptos::prelude::*;

use crate::auth::use_auth;
use crate::design_system::{
    Badge, BadgeTone, Button, ButtonSize, ButtonVariant, Card, CardPadding, Container,
    IconCalendar, IconGrid, IconMapPin, IconSearch, IconSparkles, IconX,
};

const QUICK_TAGS: [&str; 6] = [
    "Tenis",
    "Język angielski",
    "Ceramika",
    "Pianino",
    "Taniec",
    "Dla dzieci",
];

#[cfg(target_arch = "wasm32")]
async fn fetch_activities(
    q: String,
    loc: String,
    cat: String,
) -> Result<ActivityListResponse, String> {
    use gloo_net::http::Request;

    let mut req = Request::get("/api/v1/activities");
    let mut params: Vec<(&str, String)> = Vec::new();
    if !q.trim().is_empty() {
        params.push(("q", q.trim().to_string()));
    }
    if !loc.trim().is_empty() {
        params.push(("city", loc.trim().to_string()));
    }
    if !cat.trim().is_empty() {
        params.push(("category", cat.trim().to_string()));
    }
    params.push(("per_page", "6".to_string()));

    for (k, v) in params.iter() {
        req = req.query([(*k, v.as_str())]);
    }

    let response = req
        .send()
        .await
        .map_err(|_| "Brak połączenia z serwerem. Spróbuj ponownie.".to_string())?;

    if response.ok() {
        response
            .json::<ActivityListResponse>()
            .await
            .map_err(|_| "Nie udało się odczytać wyników wyszukiwania.".to_string())
    } else {
        match response.json::<kurs_shared::ApiErrorBody>().await {
            Ok(err) => Err(err.message),
            Err(_) => Err("Nie udało się pobrać wyników wyszukiwania.".to_string()),
        }
    }
}

fn format_location(item: &ActivitySummary) -> String {
    match (item.city.as_deref(), item.district.as_deref()) {
        (Some(city), Some(district)) => format!("{city} · {district}"),
        (Some(city), None) => city.to_string(),
        _ => item.delivery_mode.label_pl().to_string(),
    }
}

#[component]
pub fn HeroSection() -> impl IntoView {
    let auth = use_auth();
    let (query, set_query) = signal(String::new());
    let (location, set_location) = signal(String::new());
    let (category, set_category) = signal(String::new());
    let (searching, set_searching) = signal(false);
    let (search_error, set_search_error) = signal(Option::<String>::None);
    let (search_results, set_search_results) = signal(Option::<ActivityListResponse>::None);

    let run_search = move |q: String, loc: String, cat: String| {
        set_search_error.set(None);
        #[cfg(target_arch = "wasm32")]
        {
            set_searching.set(true);
            leptos::task::spawn_local(async move {
                match fetch_activities(q, loc, cat).await {
                    Ok(res) => set_search_results.set(Some(res)),
                    Err(msg) => {
                        set_search_results.set(None);
                        set_search_error.set(Some(msg));
                    }
                }
                set_searching.set(false);
            });
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let _ = (q, loc, cat, set_searching, set_search_results);
        }
    };

    let on_submit = move |ev: leptos::ev::SubmitEvent| {
        ev.prevent_default();
        run_search(
            query.get_untracked(),
            location.get_untracked(),
            category.get_untracked(),
        );
    };

    let clear_search = move |_| {
        set_query.set(String::new());
        set_location.set(String::new());
        set_category.set(String::new());
        set_search_error.set(None);
        set_search_results.set(None);
    };

    view! {
        <section
            id="wyszukiwarka"
            class="relative overflow-hidden border-b border-line bg-surface"
        >
            <div
                aria-hidden="true"
                class="pointer-events-none absolute inset-x-0 -top-24 h-[28rem] bg-[radial-gradient(ellipse_65%_55%_at_50%_0%,rgba(109,74,255,0.12),transparent_72%)]"
            />

            <Container class="relative py-16 sm:py-20 lg:py-24">
                <div class="mx-auto max-w-3xl text-center">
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
                                class="inline-flex h-12 items-center justify-center rounded-full bg-brand-500 px-6 text-base font-semibold text-white shadow-card transition-all duration-150 ease-out hover:bg-brand-600 active:bg-brand-700 focus-ring"
                            >
                                "Zaloguj się"
                            </a>
                        </div>
                    </Show>
                </div>

                <form
                    on:submit=on_submit
                    class="mx-auto mt-9 max-w-4xl rounded-[var(--radius-panel)] border border-line bg-surface p-2.5 shadow-popover sm:p-3"
                >
                    <div class="grid gap-2 md:grid-cols-[1.35fr_1fr_1fr_auto] md:items-center md:gap-0">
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
                                class="h-12 w-full appearance-none rounded-[var(--radius-control)] bg-transparent pl-9 pr-6 text-sm text-ink focus:bg-surface-subtle/60 focus-ring cursor-pointer"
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
                        </div>

                        <div class="md:pl-2">
                            <Button
                                r#type="submit"
                                variant=ButtonVariant::Primary
                                size=ButtonSize::Lg
                                full_width=true
                            >
                                {move || if searching.get() { "Szukanie..." } else { "Szukaj" }}
                            </Button>
                        </div>
                    </div>
                </form>

                <div class="mx-auto mt-5 flex max-w-3xl flex-wrap items-center justify-center gap-2">
                    <span class="mr-1 text-xs font-medium text-ink-muted">"Popularne:"</span>
                    {QUICK_TAGS.into_iter().map(|tag| view! {
                        <button
                            type="button"
                            on:click=move |_| {
                                set_query.set(tag.to_string());
                                run_search(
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

                <Show when=move || search_error.get().is_some()>
                    <div
                        role="alert"
                        class="mx-auto mt-5 max-w-3xl rounded-[var(--radius-control)] border border-danger-600/20 bg-danger-50 px-4 py-2.5 text-center text-xs font-medium text-danger-600"
                    >
                        {move || search_error.get().unwrap_or_default()}
                    </div>
                </Show>

                <Show when=move || search_results.get().is_some()>
                    {move || {
                        let Some(res) = search_results.get() else {
                            return ().into_any();
                        };
                        let total = res.total;
                        let items = res.items;
                        view! {
                            <div class="mx-auto mt-8 max-w-4xl rounded-[var(--radius-panel)] border border-line bg-canvas p-5 text-left shadow-card sm:p-6">
                                <div class="flex items-center justify-between gap-3 border-b border-line pb-3.5">
                                    <p class="text-sm font-semibold text-ink">
                                        {if total == 0 {
                                            "Brak wyników dla podanych kryteriów".to_string()
                                        } else {
                                            format!("Znaleziono zajęć: {total}")
                                        }}
                                    </p>
                                    <button
                                        type="button"
                                        on:click=clear_search
                                        class="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-subtle hover:text-ink cursor-pointer focus-ring"
                                    >
                                        <IconX class="h-3.5 w-3.5"/>
                                        "Wyczyść"
                                    </button>
                                </div>

                                {if items.is_empty() {
                                    view! {
                                        <p class="py-6 text-center text-sm text-ink-secondary">
                                            "Spróbuj zmienić frazę, miasto lub kategorię, aby zobaczyć więcej zajęć."
                                        </p>
                                    }.into_any()
                                } else {
                                    view! {
                                        <div class="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                                            {items.into_iter().map(|item| {
                                                let loc = format_location(&item);
                                                let schedule = item.next_schedule_label.clone().unwrap_or_else(|| "Elastyczny grafik".to_string());
                                                let price = format_price_minor(item.price_minor, &item.currency);
                                                let suffix = item.price_unit.suffix_pl();
                                                let cat_name = item.category_name.clone();
                                                let org_name = item.organizer_name.clone();
                                                let title = item.title.clone();
                                                view! {
                                                    <Card padding=CardPadding::Md interactive=true class="flex flex-col bg-surface">
                                                        <div class="flex items-center justify-between gap-2">
                                                            <Badge tone=BadgeTone::Brand>{cat_name}</Badge>
                                                            <span class="text-xs font-medium text-ink-muted truncate">{item.delivery_mode.label_pl()}</span>
                                                        </div>
                                                        <h3 class="mt-3 font-display text-sm font-semibold leading-snug text-ink">
                                                            {title}
                                                        </h3>
                                                        <p class="mt-1 text-xs font-medium text-brand-600 truncate">
                                                            {org_name}
                                                        </p>
                                                        <div class="mt-3 space-y-1 text-xs text-ink-secondary">
                                                            <p class="inline-flex items-center gap-1.5">
                                                                <IconMapPin class="h-3.5 w-3.5 shrink-0 text-ink-muted"/>
                                                                <span class="truncate">{loc}</span>
                                                            </p>
                                                            <p class="inline-flex items-center gap-1.5">
                                                                <IconCalendar class="h-3.5 w-3.5 shrink-0 text-ink-muted"/>
                                                                <span class="truncate">{schedule}</span>
                                                            </p>
                                                        </div>
                                                        <div class="mt-auto border-t border-line pt-3 flex items-baseline justify-between gap-2">
                                                            <span class="font-display text-base font-bold text-ink tabular-nums">{price}</span>
                                                            <span class="text-[11px] text-ink-muted">{suffix}</span>
                                                        </div>
                                                    </Card>
                                                }
                                            }).collect_view()}
                                        </div>
                                    }.into_any()
                                }}
                            </div>
                        }.into_any()
                    }}
                </Show>

                <dl class="mx-auto mt-14 grid max-w-3xl grid-cols-2 gap-6 border-t border-line pt-8 text-center sm:grid-cols-3">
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
