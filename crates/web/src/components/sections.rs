//! Main landing page sections: categories, listings, nearby filter, how-it-works,
//! participant & organizer value propositions, and final CTA.

use leptos::prelude::*;

use crate::auth::use_auth;
use crate::components::activity_card::ActivityCard;
use crate::data::demo::{
    CategoryIcon, DEMO_CATEGORIES, DEMO_CITIES, FEATURED_ACTIVITIES, RECOMMENDED_ACTIVITIES,
    all_demo_activities,
};
use crate::design_system::{
    Badge, BadgeTone, ButtonSize, ButtonVariant, Card, CardPadding, HeadingAlign, IconActivity,
    IconArrowRight, IconCalendar, IconCheckCircle, IconCode, IconDumbbell, IconGlobe, IconLayers,
    IconMusic, IconPalette, IconShieldCheck, IconSmile, IconUsers, IconUtensils, LinkButton,
    Section, SectionHeading, SectionSurface,
};

fn render_category_icon(icon: CategoryIcon) -> AnyView {
    match icon {
        CategoryIcon::Sport => view! { <IconDumbbell class="h-5 w-5"/> }.into_any(),
        CategoryIcon::Languages => view! { <IconGlobe class="h-5 w-5"/> }.into_any(),
        CategoryIcon::Music => view! { <IconMusic class="h-5 w-5"/> }.into_any(),
        CategoryIcon::Dance => view! { <IconActivity class="h-5 w-5"/> }.into_any(),
        CategoryIcon::Art => view! { <IconPalette class="h-5 w-5"/> }.into_any(),
        CategoryIcon::Coding => view! { <IconCode class="h-5 w-5"/> }.into_any(),
        CategoryIcon::Cooking => view! { <IconUtensils class="h-5 w-5"/> }.into_any(),
        CategoryIcon::Kids => view! { <IconSmile class="h-5 w-5"/> }.into_any(),
    }
}

#[component]
pub fn CategoriesSection() -> impl IntoView {
    view! {
        <Section id="kategorie" surface=SectionSurface::Canvas class="home-section-canvas">
            <div
                data-scroll-reveal=""
                class="scroll-reveal flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"
            >
                <SectionHeading
                    eyebrow="Kategorie"
                    title="Popularne kategorie zajęć"
                    subtitle="Wybierz obszar, który najbardziej pasuje do Twoich celów lub zainteresowań dziecka."
                />
                <a
                    href="#wyroznione"
                    class="inline-flex items-center gap-1.5 text-sm font-medium text-brand-600 hover:text-brand-700 transition-colors shrink-0"
                >
                    "Zobacz przykładowe zajęcia"
                    <IconArrowRight class="h-4 w-4"/>
                </a>
            </div>

            <div class="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {DEMO_CATEGORIES.into_iter().enumerate().map(|(idx, cat)| {
                    let delay = format!("--reveal-delay: {}ms;", (idx % 4) * 55);
                    view! {
                        <a
                            href="#w-okolicy"
                            data-scroll-reveal=""
                            style=delay
                            class="scroll-reveal group focus-ring rounded-[var(--radius-card)]"
                        >
                            <Card padding=CardPadding::Md interactive=true class="h-full">
                                <div class="flex items-start justify-between gap-3">
                                    <span class="inline-flex h-11 w-11 items-center justify-center rounded-[var(--radius-control)] bg-brand-100 text-brand-600 transition-colors group-hover:bg-brand-500 group-hover:text-white">
                                        {render_category_icon(cat.icon)}
                                    </span>
                                    <span class="text-xs font-semibold text-ink-muted tabular-nums">
                                        {cat.listing_count}
                                    </span>
                                </div>
                                <h3 class="mt-4 font-display text-base font-semibold text-ink group-hover:text-brand-600 transition-colors">
                                    {cat.label}
                                </h3>
                                <p class="mt-1 text-xs leading-relaxed text-ink-secondary">
                                    {cat.subtitle}
                                </p>
                            </Card>
                        </a>
                    }
                }).collect_view()}
            </div>
        </Section>
    }
}

#[component]
pub fn FeaturedSection() -> impl IntoView {
    view! {
        <Section id="wyroznione" surface=SectionSurface::White class="home-section-surface border-y border-line">
            <div
                data-scroll-reveal=""
                class="scroll-reveal flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"
            >
                <SectionHeading
                    eyebrow="Wybrane dla Ciebie"
                    title="Wyróżnione zajęcia"
                    subtitle="Przykładowe oferty pokazujące, jak przejrzyście prezentujemy grupy, terminy i ceny."
                />
                <Badge tone=BadgeTone::Outline>"Dane przykładowe"</Badge>
            </div>

            <div class="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
                {FEATURED_ACTIVITIES.into_iter().enumerate().map(|(idx, item)| {
                    let delay = format!("--reveal-delay: {}ms;", idx * 70);
                    view! {
                        <div data-scroll-reveal="" style=delay class="scroll-reveal h-full [&>*]:h-full">
                            <ActivityCard activity=item/>
                        </div>
                    }
                }).collect_view()}
            </div>
        </Section>
    }
}

#[component]
pub fn RecommendedSection() -> impl IntoView {
    view! {
        <Section id="polecane" surface=SectionSurface::Canvas class="home-section-canvas">
            <div data-scroll-reveal="" class="scroll-reveal">
                <SectionHeading
                    eyebrow="Rekomendacje"
                    title="Polecane zajęcia i warsztaty"
                    subtitle="Małe grupy, sprawdzeni instruktorzy i czytelny harmonogram — stacjonarnie oraz online."
                />
            </div>

            <div class="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
                {RECOMMENDED_ACTIVITIES.into_iter().enumerate().map(|(idx, item)| {
                    let delay = format!("--reveal-delay: {}ms;", idx * 70);
                    view! {
                        <div data-scroll-reveal="" style=delay class="scroll-reveal h-full [&>*]:h-full">
                            <ActivityCard activity=item/>
                        </div>
                    }
                }).collect_view()}
            </div>
        </Section>
    }
}

#[component]
pub fn NearbySection() -> impl IntoView {
    let (selected_city, set_selected_city) = signal("Wszystkie");

    let filtered_activities = move || {
        let city = selected_city.get();
        let all = all_demo_activities();
        if city == "Wszystkie" {
            all.into_iter().take(3).collect::<Vec<_>>()
        } else {
            all.into_iter()
                .filter(|item| item.city == city)
                .collect::<Vec<_>>()
        }
    };

    view! {
        <Section id="w-okolicy" surface=SectionSurface::White class="home-section-surface border-y border-line">
            <div
                data-scroll-reveal=""
                class="scroll-reveal flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between"
            >
                <SectionHeading
                    eyebrow="Blisko Ciebie"
                    title="Popularne w Twojej okolicy"
                    subtitle="Przełącz miasto, aby zobaczyć podgląd filtrowania zajęć po lokalizacji lub trybie online."
                />

                <div class="flex flex-wrap gap-2" role="tablist" aria-label="Filtr miasta">
                    {DEMO_CITIES.into_iter().map(|city| {
                        let is_active = move || selected_city.get() == city;
                        view! {
                            <button
                                type="button"
                                role="tab"
                                aria-selected=move || is_active().to_string()
                                on:click=move |_| set_selected_city.set(city)
                                class=move || {
                                    if is_active() {
                                        "rounded-full bg-brand-500 px-3.5 py-1.5 text-xs font-medium text-white shadow-xs transition-colors cursor-pointer focus-ring"
                                    } else {
                                        "rounded-full border border-line bg-canvas px-3.5 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:border-brand-300 hover:text-ink cursor-pointer focus-ring"
                                    }
                                }
                            >
                                {city}
                            </button>
                        }
                    }).collect_view()}
                </div>
            </div>

            <div
                data-scroll-reveal=""
                style="--reveal-delay: 80ms;"
                class="scroll-reveal mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3"
            >
                {move || filtered_activities()
                    .into_iter()
                    .map(|item| view! { <ActivityCard activity=item/> })
                    .collect_view()}
            </div>
        </Section>
    }
}

#[component]
pub fn HowItWorksSection() -> impl IntoView {
    let steps = [
        (
            "01",
            "Odkryj zajęcia",
            "Przeszukuj kursy, lekcje indywidualne i warsztaty według kategorii, wieku, miasta lub zajęć online.",
        ),
        (
            "02",
            "Wybierz grupę i termin",
            "Sprawdź harmonogram, wolne miejsca, poziom zaawansowania i jasne zasady uczestnictwa przed zapisem.",
        ),
        (
            "03",
            "Zapisz się i zarządzaj wszystkim",
            "Wszystkie rezerwacje, przypomnienia i informacje od organizatora będą dostępne w jednym panelu.",
        ),
    ];

    view! {
        <Section id="jak-to-dziala" surface=SectionSurface::Tint class="home-section-tint">
            <div data-scroll-reveal="" class="scroll-reveal">
                <SectionHeading
                    eyebrow="Jak to działa"
                    title="Od pomysłu do pierwszych zajęć w trzech krokach"
                    subtitle="Projektujemy platformę tak, aby zapis na zajęcia trwał minutę — bez telefonów i rozrzuconych wiadomości."
                    align=HeadingAlign::Center
                />
            </div>

            <div class="mt-12 grid grid-cols-1 gap-6 md:grid-cols-3">
                {steps.into_iter().enumerate().map(|(idx, (num, title, body))| {
                    let delay = format!("--reveal-delay: {}ms;", idx * 80);
                    view! {
                        <div data-scroll-reveal="" style=delay class="scroll-reveal h-full">
                            <Card padding=CardPadding::Lg class="relative h-full border-brand-200/70">
                                <span class="font-display text-sm font-bold text-brand-500 tabular-nums">
                                    {num}
                                </span>
                                <h3 class="mt-3 font-display text-lg font-semibold text-ink">
                                    {title}
                                </h3>
                                <p class="mt-2 text-sm leading-relaxed text-ink-secondary">
                                    {body}
                                </p>
                            </Card>
                        </div>
                    }
                }).collect_view()}
            </div>
        </Section>
    }
}

#[component]
pub fn BenefitsSection() -> impl IntoView {
    let auth = use_auth();
    let participant_points = [
        "Wiarygodne informacje o wieku, poziomie i wielkości grupy",
        "Przejrzysty podział na zajęcia stacjonarne i online",
        "Wygodne zarządzanie zapisami dla siebie i dzieci w jednym miejscu",
        "Czytelne zasady rezygnacji i przypomnienia o nadchodzących spotkaniach",
    ];

    let organizer_points = [
        "Tworzenie zajęć, cyklicznych grup i limitów miejsc w kilku kliknięciach",
        "Przejrzyste listy uczestników oraz wygodne sprawdzanie obecności",
        "Dotarcie do lokalnych rodziców, uczniów i dorosłych szukających zajęć",
        "Prosty, uczciwy model biznesowy: 2% prowizji od kwalifikowanych transakcji",
    ];

    view! {
        <Section id="korzysci" surface=SectionSurface::White class="home-section-surface">
            <div class="grid gap-12 lg:grid-cols-2 lg:items-center lg:gap-16">
                <div data-scroll-reveal="" class="scroll-reveal">
                    <p class="text-xs font-semibold uppercase tracking-[0.08em] text-brand-600">
                        "Dla uczestników i rodziców"
                    </p>
                    <h2 class="mt-2.5 font-display text-2xl font-semibold tracking-[-0.02em] text-ink sm:text-3xl">
                        "Mniej szukania, więcej spokoju w tygodniu"
                    </h2>
                    <p class="mt-3 text-base leading-relaxed text-ink-secondary">
                        "Zaprojektowane z myślą o rodzinach i dorosłych, którzy cenią czas, przejrzystość i bezpieczeństwo danych."
                    </p>

                    <ul class="mt-6 space-y-3.5">
                        {participant_points.into_iter().map(|point| view! {
                            <li class="flex items-start gap-3 text-sm text-ink-secondary">
                                <span class="mt-0.5 text-brand-500">
                                    <IconCheckCircle class="h-5 w-5"/>
                                </span>
                                <span>{point}</span>
                            </li>
                        }).collect_view()}
                    </ul>
                </div>

                <div data-scroll-reveal="" style="--reveal-delay: 100ms;" class="scroll-reveal">
                    <Card padding=CardPadding::Lg class="bg-canvas border-line">
                    <div class="flex items-center justify-between border-b border-line pb-4">
                        <div>
                            <p class="text-xs font-medium text-ink-muted">"Podgląd harmonogramu"</p>
                            <p class="mt-0.5 font-display text-base font-semibold text-ink">"Najbliższe zajęcia"</p>
                        </div>
                        <Badge tone=BadgeTone::Brand>"Ten tydzień"</Badge>
                    </div>
                    <div class="mt-4 space-y-3">
                        <div class="flex items-center justify-between rounded-[var(--radius-control)] border border-line bg-surface p-3.5">
                            <div class="flex items-center gap-3">
                                <span class="flex h-9 w-9 items-center justify-center rounded-[var(--radius-control)] bg-brand-100 text-brand-600">
                                    <IconCalendar class="h-4 w-4"/>
                                </span>
                                <div>
                                    <p class="text-sm font-semibold text-ink">"Tenis ziemny · grupa A"</p>
                                    <p class="text-xs text-ink-muted">"Wtorek, 18:30 · Mokotów"</p>
                                </div>
                            </div>
                            <Badge tone=BadgeTone::Success>"Zapisano"</Badge>
                        </div>
                        <div class="flex items-center justify-between rounded-[var(--radius-control)] border border-line bg-surface p-3.5">
                            <div class="flex items-center gap-3">
                                <span class="flex h-9 w-9 items-center justify-center rounded-[var(--radius-control)] bg-brand-100 text-brand-600">
                                    <IconUsers class="h-4 w-4"/>
                                </span>
                                <div>
                                    <p class="text-sm font-semibold text-ink">"Robotyka i Python"</p>
                                    <p class="text-xs text-ink-muted">"Piątek, 16:30 · Śródmieście"</p>
                                </div>
                            </div>
                            <Badge tone=BadgeTone::Neutral>"10–14 lat"</Badge>
                        </div>
                        <div class="flex items-center justify-between rounded-[var(--radius-control)] border border-line bg-surface p-3.5">
                            <div class="flex items-center gap-3">
                                <span class="flex h-9 w-9 items-center justify-center rounded-[var(--radius-control)] bg-brand-100 text-brand-600">
                                    <IconShieldCheck class="h-4 w-4"/>
                                </span>
                                <div>
                                    <p class="text-sm font-semibold text-ink">"Bezpieczeństwo i prywatność"</p>
                                    <p class="text-xs text-ink-muted">"Osobne profile opiekuna i uczestnika"</p>
                                </div>
                            </div>
                            <Badge tone=BadgeTone::Outline>"Plan"</Badge>
                        </div>
                    </div>
                </Card>
                </div>
            </div>

            <div id="dla-organizatorow" class="mt-20 grid gap-12 border-t border-line pt-20 lg:grid-cols-2 lg:items-center lg:gap-16">
                <div data-scroll-reveal="" class="scroll-reveal order-2 lg:order-1">
                    <Card padding=CardPadding::Lg class="bg-[#191827] text-white border-[#191827] dark:bg-[#19172c] dark:border-brand-400/25">
                    <div class="flex items-center justify-between gap-4 border-b border-white/10 pb-5">
                        <div>
                            <p class="text-xs font-medium text-white/60">"Model prowizyjny"</p>
                            <p class="mt-1 font-display text-3xl font-bold tracking-tight tabular-nums">
                                "2%"
                            </p>
                        </div>
                        <span class="inline-flex h-11 w-11 items-center justify-center rounded-[var(--radius-control)] bg-brand-500/25 text-brand-300 dark:text-brand-400">
                            <IconLayers class="h-5 w-5"/>
                        </span>
                    </div>
                    <p class="mt-4 text-sm leading-relaxed text-white/75">
                        "Bez ukrytych abonamentów na start. Płatności online (w tym karty i BLIK) zintegrujemy poprzez licencjonowanego operatora marketplace — bez własnego portfela środków."
                    </p>
                    <div class="mt-6 grid grid-cols-2 gap-3 text-xs">
                        <div class="rounded-[var(--radius-control)] border border-white/10 bg-white/5 p-3.5">
                            <p class="font-semibold text-white">"Grupy i limity"</p>
                            <p class="mt-1 text-white/60">"Cykliczne harmonogramy"</p>
                        </div>
                        <div class="rounded-[var(--radius-control)] border border-white/10 bg-white/5 p-3.5">
                            <p class="font-semibold text-white">"Lista obecności"</p>
                            <p class="mt-1 text-white/60">"Historia i frekwencja"</p>
                        </div>
                    </div>
                </Card>
                </div>

                <div data-scroll-reveal="" style="--reveal-delay: 100ms;" class="scroll-reveal order-1 lg:order-2">
                    <p class="text-xs font-semibold uppercase tracking-[0.08em] text-brand-600">
                        "Dla organizatorów i instruktorów"
                    </p>
                    <h2 class="mt-2.5 font-display text-2xl font-semibold tracking-[-0.02em] text-ink sm:text-3xl">
                        "Jedno narzędzie do promocji i prowadzenia grup"
                    </h2>
                    <p class="mt-3 text-base leading-relaxed text-ink-secondary">
                        "Niezależnie od tego, czy prowadzisz szkołę tańca, klub sportowy, pracownię czy lekcje indywidualne — Kursingo porządkuje zapisy i obecność."
                    </p>

                    <ul class="mt-6 space-y-3.5">
                        {organizer_points.into_iter().map(|point| view! {
                            <li class="flex items-start gap-3 text-sm text-ink-secondary">
                                <span class="mt-0.5 text-brand-500">
                                    <IconCheckCircle class="h-5 w-5"/>
                                </span>
                                <span>{point}</span>
                            </li>
                        }).collect_view()}
                    </ul>

                    <div class="mt-8 flex flex-wrap gap-3">
                        <a
                            href=move || if auth.is_logged_in() { "/konto#profil" } else { "/rejestracja" }
                            class=crate::design_system::button::compose_button_classes(
                                ButtonVariant::Primary,
                                ButtonSize::Lg,
                                false,
                                "",
                            )
                        >
                            "Dołącz jako organizator"
                            <IconArrowRight class="h-4 w-4"/>
                        </a>
                    </div>
                </div>
            </div>
        </Section>
    }
}

#[component]
pub fn CtaSection() -> impl IntoView {
    view! {
        <Section surface=SectionSurface::Canvas class="home-section-canvas">
            <div
                data-scroll-reveal=""
                class="scroll-reveal relative overflow-hidden rounded-[var(--radius-panel)] border border-brand-200 bg-brand-100/90 backdrop-blur-sm px-6 py-12 text-center sm:px-12 sm:py-16"
            >
                <div
                    aria-hidden="true"
                    data-parallax-el=""
                    data-parallax-speed="0.22"
                    data-parallax-x="-0.03"
                    class="parallax-el pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-brand-500/15 blur-2xl"
                />
                <div
                    aria-hidden="true"
                    data-parallax-el=""
                    data-parallax-speed="-0.18"
                    data-parallax-x="0.03"
                    class="parallax-el pointer-events-none absolute -bottom-24 -left-24 h-64 w-64 rounded-full bg-brand-600/12 blur-2xl"
                />

                <div class="relative mx-auto max-w-3xl">
                    <h2 class="font-display text-2xl font-bold tracking-[-0.02em] text-ink sm:text-3xl lg:text-4xl">
                        "Gotowy na nowe zajęcia lub nowych uczestników?"
                    </h2>
                    <p class="mt-3.5 text-base leading-relaxed text-ink-secondary">
                        "Budujemy platformę etap po etapie. Sprawdź przykładową ofertę lub wróć do wyszukiwarki, aby przetestować interfejs."
                    </p>
                    <div class="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
                        <LinkButton href="#wyszukiwarka" variant=ButtonVariant::Primary size=ButtonSize::Lg>
                            "Znajdź zajęcia"
                            <IconArrowRight class="h-4 w-4"/>
                        </LinkButton>
                        <LinkButton href="#dla-organizatorow" variant=ButtonVariant::Secondary size=ButtonSize::Lg>
                            "Poznaj ofertę dla organizatorów"
                        </LinkButton>
                    </div>
                </div>
            </div>
        </Section>
    }
}
