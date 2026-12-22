//! Card for live marketplace activities returned by `/api/v1/activities`.

use kurs_shared::marketplace::{ActivitySummary, format_price_minor};
use leptos::prelude::*;

use crate::data::format::format_age_range_or;
use crate::design_system::{
    Badge, BadgeTone, Card, CardPadding, IconCalendar, IconMapPin, IconSparkles, IconStar,
};

fn location_label(activity: &ActivitySummary) -> String {
    match (activity.city.as_deref(), activity.district.as_deref()) {
        (Some(city), Some(district)) => format!("{city} · {district}"),
        (Some(city), None) => city.to_string(),
        _ => activity.delivery_mode.label_pl().to_string(),
    }
}

/// Marketplace card linking to the activity detail page.
#[component]
pub fn LiveActivityCard(activity: ActivitySummary) -> impl IntoView {
    let slug = activity.slug.clone();
    let href = format!("/zajecia/{slug}");
    let title = activity.title.clone();
    let category = activity.category_name.clone();
    let organizer = activity.organizer_name.clone();
    let verified = activity.organizer_verified;
    let location = location_label(&activity);
    let schedule = activity
        .next_schedule_label
        .clone()
        .unwrap_or_else(|| "Elastyczny grafik".to_string());
    let price = format_price_minor(activity.price_minor, &activity.currency);
    let price_suffix = activity.price_unit.suffix_pl().to_string();
    let age = format_age_range_or(activity.min_age_years, activity.max_age_years);
    let cover = activity.cover_image_url.clone();
    let category_initial = activity
        .category_name
        .chars()
        .next()
        .map(|c| c.to_string())
        .unwrap_or_default();

    view! {
        <a href=href class="group block h-full focus-ring rounded-[var(--radius-card)]">
            <Card padding=CardPadding::None interactive=true class="flex h-full flex-col overflow-hidden">
                <div class="relative aspect-[3/2] w-full overflow-hidden bg-gradient-to-br from-brand-100 via-surface-subtle to-brand-50">
                    {match cover {
                        Some(src) => view! {
                            <img
                                src=src
                                alt=title.clone()
                                loading="lazy"
                                class="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
                            />
                        }.into_any(),
                        None => view! {
                            <div class="flex h-full w-full items-center justify-center">
                                <span class="flex h-14 w-14 items-center justify-center rounded-full bg-surface/80 text-brand-600 shadow-xs">
                                    <IconSparkles class="h-6 w-6"/>
                                </span>
                            </div>
                        }.into_any(),
                    }}
                    <div class="absolute left-3 top-3 flex items-center gap-1.5">
                        <Badge tone=BadgeTone::Neutral class="bg-surface/92 backdrop-blur-sm border-white/60 dark:border-white/15 text-ink">
                            {category}
                        </Badge>
                    </div>
                    {activity.is_featured.then(|| view! {
                        <div class="absolute right-3 top-3">
                            <Badge tone=BadgeTone::Brand class="bg-brand-500 text-white border-brand-500">
                                <IconStar class="h-3 w-3"/>
                                "Wyróżnione"
                            </Badge>
                        </div>
                    })}
                    <span class="sr-only">{category_initial}</span>
                </div>

                <div class="flex flex-1 flex-col p-5">
                    <div class="flex items-center justify-between gap-2 text-xs">
                        <span class="inline-flex min-w-0 items-center gap-1 font-medium text-brand-600">
                            <span class="truncate">{organizer}</span>
                            {verified.then(|| view! {
                                <span class="shrink-0 rounded-full bg-brand-100 px-1.5 py-0.5 text-[10px] font-semibold text-brand-700">
                                    "✓"
                                </span>
                            })}
                        </span>
                        <span class="shrink-0 text-ink-muted">
                            {activity.delivery_mode.label_pl()}
                        </span>
                    </div>

                    <h3 class="mt-2 font-display text-[1.0625rem] font-semibold leading-snug text-ink transition-colors group-hover:text-brand-600">
                        {title}
                    </h3>
                    <p class="mt-1 line-clamp-2 text-xs leading-relaxed text-ink-secondary">
                        {activity.summary.clone()}
                    </p>

                    <div class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-ink-secondary">
                        <span class="inline-flex items-center gap-1.5">
                            <IconMapPin class="h-3.5 w-3.5 text-ink-muted"/>
                            <span class="truncate">{location}</span>
                        </span>
                        <span class="inline-flex items-center gap-1.5">
                            <IconCalendar class="h-3.5 w-3.5 text-ink-muted"/>
                            <span class="truncate">{schedule}</span>
                        </span>
                    </div>

                    <div class="mt-auto pt-5">
                        <div class="flex items-end justify-between gap-3 border-t border-line pt-4">
                            <span class="text-[11px] font-medium text-ink-muted">{age}</span>
                            <div class="text-right">
                                <p class="font-display text-lg font-bold leading-none tracking-tight text-ink tabular-nums">
                                    {price}
                                </p>
                                <p class="mt-1 text-[11px] text-ink-muted">{price_suffix}</p>
                            </div>
                        </div>
                    </div>
                </div>
            </Card>
        </a>
    }
}
