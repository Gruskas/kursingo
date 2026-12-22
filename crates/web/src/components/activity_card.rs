//! Reusable marketplace activity card component.

use leptos::prelude::*;

use crate::data::api::encode_query;
use crate::data::demo::{ActivityCardData, AvailabilityTone};
use crate::design_system::{
    Badge, BadgeTone, Card, CardPadding, IconCalendar, IconHeart, IconMapPin, IconStar,
};

#[component]
pub fn ActivityCard(activity: ActivityCardData) -> impl IntoView {
    let (saved, set_saved) = signal(false);
    let price = activity.formatted_price();
    let href = format!(
        "/szukaj?{}",
        encode_query(&[("q", activity.title.to_string())])
    );

    view! {
        <Card padding=CardPadding::None interactive=true class="relative flex flex-col overflow-hidden group">
            <a
                href=href
                aria-label=format!("Szukaj zajęć: {}", activity.title)
                class="absolute inset-0 z-20 rounded-[var(--radius-card)] focus-ring"
            ></a>

            <div class="relative aspect-[3/2] w-full overflow-hidden bg-surface-subtle">
                <img
                    src=activity.image_src
                    alt=activity.image_alt
                    loading="lazy"
                    class="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
                />

                <div class="absolute left-3 top-3 flex items-center gap-1.5">
                    <Badge tone=BadgeTone::Neutral class="bg-surface/92 backdrop-blur-sm border-white/60 dark:border-white/15 text-ink">
                        {activity.category_label}
                    </Badge>
                </div>

                <button
                    type="button"
                    aria-label=move || if saved.get() { "Usuń z zapisanych" } else { "Zapisz zajęcia" }
                    aria-pressed=move || saved.get().to_string()
                    on:click=move |_| set_saved.update(|v| *v = !*v)
                    class=move || {
                        if saved.get() {
                            "absolute right-3 top-3 z-30 inline-flex h-8 w-8 items-center justify-center rounded-full bg-brand-500 text-white shadow-sm transition-all cursor-pointer focus-ring"
                        } else {
                            "absolute right-3 top-3 z-30 inline-flex h-8 w-8 items-center justify-center rounded-full bg-surface/90 text-ink-secondary shadow-sm backdrop-blur-sm transition-all hover:bg-surface hover:text-brand-600 cursor-pointer focus-ring"
                        }
                    }
                >
                    <IconHeart class="h-4 w-4"/>
                </button>
            </div>

            <div class="flex flex-1 flex-col p-5">
                <div class="flex items-center justify-between gap-2 text-xs">
                    <span class="font-medium text-brand-600 truncate">{activity.organizer}</span>
                    <span class="inline-flex shrink-0 items-center gap-1 font-semibold text-ink tabular-nums">
                        <IconStar class="h-3.5 w-3.5 text-warning-600"/>
                        {activity.rating}
                        <span class="font-normal text-ink-muted">
                            {format!("({})", activity.review_count)}
                        </span>
                    </span>
                </div>

                <h3 class="mt-2 font-display text-[1.0625rem] font-semibold leading-snug text-ink group-hover:text-brand-600 transition-colors">
                    {activity.title}
                </h3>

                <div class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-ink-secondary">
                    <span class="inline-flex items-center gap-1.5">
                        <IconMapPin class="h-3.5 w-3.5 text-ink-muted"/>
                        {format!("{} · {}", activity.city, activity.district_or_mode)}
                    </span>
                    <span class="inline-flex items-center gap-1.5">
                        <IconCalendar class="h-3.5 w-3.5 text-ink-muted"/>
                        {activity.schedule}
                    </span>
                </div>

                <div class="mt-auto pt-5">
                    <div class="flex items-end justify-between gap-3 border-t border-line pt-4">
                        <div class="flex flex-col gap-1">
                            <span class="text-[11px] font-medium text-ink-muted">{activity.age_range}</span>
                            {match activity.availability {
                                AvailabilityTone::Available => view! {
                                    <Badge tone=BadgeTone::Success>"Wolne miejsca"</Badge>
                                }.into_any(),
                                AvailabilityTone::FewLeft => view! {
                                    <Badge tone=BadgeTone::Warning>"Ostatnie miejsca"</Badge>
                                }.into_any(),
                            }}
                        </div>

                        <div class="text-right">
                            <p class="font-display text-lg font-bold tracking-tight text-ink tabular-nums leading-none">
                                {price}
                            </p>
                            <p class="mt-1 text-[11px] text-ink-muted">{activity.price_unit}</p>
                        </div>
                    </div>
                </div>
            </div>
        </Card>
    }
}
