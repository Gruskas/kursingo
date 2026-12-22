//! Crisp 24x24 stroke-based inline SVG icons and brand logo mark.
//! Kept as lightweight Rust components with zero runtime JS overhead.

use leptos::prelude::*;

fn icon_class(extra: String) -> String {
    if extra.is_empty() {
        "h-5 w-5 shrink-0".to_string()
    } else {
        format!("shrink-0 {extra}")
    }
}

/// Primary Kursingo purple monogram mark.
#[component]
pub fn BrandMark(#[prop(optional, into)] class: String) -> impl IntoView {
    let classes = if class.is_empty() {
        "h-8 w-8 shrink-0".to_string()
    } else {
        class
    };

    view! {
        <svg
            class=classes
            viewBox="0 0 32 32"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
        >
            <rect width="32" height="32" rx="8" class="fill-brand-500"/>
            <path
                d="M11 8.5v15M11 16.5l8.5-8M14.5 13.5l5.5 10"
                stroke="#FFFFFF"
                stroke-width="2.6"
                stroke-linecap="round"
                stroke-linejoin="round"
            />
        </svg>
    }
}

#[component]
pub fn IconSearch(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7"/>
            <path d="m20 20-3.5-3.5"/>
        </svg>
    }
}

#[component]
pub fn IconMapPin(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M20 10c0 5-8 11-8 11s-8-6-8-11a8 8 0 0 1 16 0Z"/>
            <circle cx="12" cy="10" r="2.75"/>
        </svg>
    }
}

#[component]
pub fn IconGrid(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect x="3" y="3" width="7" height="7" rx="1.5"/>
            <rect x="14" y="3" width="7" height="7" rx="1.5"/>
            <rect x="3" y="14" width="7" height="7" rx="1.5"/>
            <rect x="14" y="14" width="7" height="7" rx="1.5"/>
        </svg>
    }
}

#[component]
pub fn IconMessage(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M20.5 11.5a8.5 8.5 0 0 1-8.5 8.5 8.6 8.6 0 0 1-3.8-.9L3 20.5l1.4-5.2a8.6 8.6 0 0 1-.9-3.8 8.5 8.5 0 0 1 8.5-8.5h.5a8.5 8.5 0 0 1 8 8v.5Z"/>
        </svg>
    }
}

#[component]
pub fn IconChevronDown(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="m6 9 6 6 6-6"/>
        </svg>
    }
}

#[component]
pub fn IconArrowLeft(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M19 12H5"/>
            <path d="m11 18-6-6 6-6"/>
        </svg>
    }
}

#[component]
pub fn IconArrowRight(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M5 12h14"/>
            <path d="m13 6 6 6-6 6"/>
        </svg>
    }
}

#[component]
pub fn IconSend(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M21.5 2.5 10.5 13.5"/>
            <path d="m21.5 2.5-6.8 19-4.2-8-8-4.2 19-6.8Z"/>
        </svg>
    }
}

#[component]
pub fn IconStar(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M12 2.75l2.8 5.68 6.27.91-4.54 4.42 1.07 6.24L12 17.05 6.4 20l1.07-6.24L2.93 9.34l6.27-.91L12 2.75Z"/>
        </svg>
    }
}

#[component]
pub fn IconUsers(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/>
            <circle cx="9" cy="7" r="4"/>
            <path d="M22 21v-2a4 4 0 0 0-3-3.87"/>
            <path d="M16 3.13a4 4 0 0 1 0 7.75"/>
        </svg>
    }
}

#[component]
pub fn IconCalendar(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/>
            <path d="M16 2.5v4M8 2.5v4M3 10h18"/>
        </svg>
    }
}

#[component]
pub fn IconClock(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9"/>
            <path d="M12 7v5l3.2 1.8"/>
        </svg>
    }
}

#[component]
pub fn IconShieldCheck(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 3 4.5 6.2v5.4c0 4.8 3.2 8.7 7.5 9.9 4.3-1.2 7.5-5.1 7.5-9.9V6.2L12 3Z"/>
            <path d="m9 12.2 2 2 4-4.2"/>
        </svg>
    }
}

#[component]
pub fn IconSparkles(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="m12 3 1.7 4.8L18.5 9.5l-4.8 1.7L12 16l-1.7-4.8L5.5 9.5l4.8-1.7L12 3Z"/>
            <path d="m19 16 .8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z"/>
        </svg>
    }
}

#[component]
pub fn IconHeart(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M19.5 13.5 12 20.5l-7.5-7a4.95 4.95 0 0 1 7-7l.5.5.5-.5a4.95 4.95 0 0 1 7 7Z"/>
        </svg>
    }
}

#[component]
pub fn IconMenu(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16"/>
        </svg>
    }
}

#[component]
pub fn IconX(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18"/>
        </svg>
    }
}

#[component]
pub fn IconCheck(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="m5 12.5 4.5 4.5L19 7.5"/>
        </svg>
    }
}

#[component]
pub fn IconDumbbell(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/>
        </svg>
    }
}

#[component]
pub fn IconGlobe(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9"/>
            <path d="M3.5 9h17M3.5 15h17M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>
        </svg>
    }
}

#[component]
pub fn IconMusic(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M9 18V6l11-2v12"/>
            <circle cx="6.5" cy="18" r="2.5"/>
            <circle cx="17.5" cy="16" r="2.5"/>
        </svg>
    }
}

#[component]
pub fn IconPalette(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 3a9 9 0 1 0 0 18 2.2 2.2 0 0 0 2.2-2.2c0-.6-.2-1.1-.6-1.5-.4-.4-.6-.9-.6-1.5 0-1.2 1-2.2 2.2-2.2h2.3A3.5 3.5 0 0 0 21 10.1 9 9 0 0 0 12 3Z"/>
            <circle cx="7.5" cy="10.5" r="1" fill="currentColor" stroke="none"/>
            <circle cx="11" cy="7.5" r="1" fill="currentColor" stroke="none"/>
            <circle cx="15.5" cy="8.5" r="1" fill="currentColor" stroke="none"/>
        </svg>
    }
}

#[component]
pub fn IconCode(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="m8 8-4 4 4 4M16 8l4 4-4 4M14 5l-4 14"/>
        </svg>
    }
}

#[component]
pub fn IconUtensils(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M4 3v6a3 3 0 0 0 6 0V3M7 3v18M17 3v18M17 3c2.5 0 3 2.5 3 5.5S19 12 17 12"/>
        </svg>
    }
}

#[component]
pub fn IconSmile(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9"/>
            <path d="M8.5 14.5a4.5 4.5 0 0 0 7 0"/>
            <circle cx="9" cy="9.75" r="0.85" fill="currentColor" stroke="none"/>
            <circle cx="15" cy="9.75" r="0.85" fill="currentColor" stroke="none"/>
        </svg>
    }
}

#[component]
pub fn IconActivity(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M3 12h4l2.5-6.5L14 18.5l2.5-6.5H21"/>
        </svg>
    }
}

#[component]
pub fn IconLayers(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="m12 3 9 4.8-9 4.8-9-4.8L12 3Z"/>
            <path d="m3 12.2 9 4.8 9-4.8"/>
            <path d="m3 16.5 9 4.5 9-4.5"/>
        </svg>
    }
}

#[component]
pub fn IconCheckCircle(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9"/>
            <path d="m8.5 12.2 2.4 2.4 4.8-5"/>
        </svg>
    }
}

#[component]
pub fn IconSwitchHorizontal(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M16 3l4 4-4 4"/>
            <path d="M20 7H4"/>
            <path d="M8 21l-4-4 4-4"/>
            <path d="M4 17h16"/>
        </svg>
    }
}

#[component]
pub fn IconSun(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="4"/>
            <path d="M12 2.5v2M12 19.5v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2.5 12h2M19.5 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>
        </svg>
    }
}

#[component]
pub fn IconMoon(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z"/>
        </svg>
    }
}

#[component]
pub fn IconUpload(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
            <path d="m17 8-5-5-5 5"/>
            <path d="M12 3v12"/>
        </svg>
    }
}

#[component]
pub fn IconTrash(#[prop(optional, into)] class: String) -> impl IntoView {
    view! {
        <svg class=icon_class(class) viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M3 6h18"/>
            <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/>
            <path d="M10 11v6M14 11v6"/>
        </svg>
    }
}
