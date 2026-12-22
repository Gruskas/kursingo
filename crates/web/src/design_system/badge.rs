//! Compact badge / pill component for categories, statuses, and metadata.

use leptos::prelude::*;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum BadgeTone {
    #[default]
    Brand,
    Neutral,
    Success,
    Warning,
    Outline,
}

impl BadgeTone {
    pub const fn classes(self) -> &'static str {
        match self {
            Self::Brand => "bg-brand-100 text-brand-700 border border-brand-200/70",
            Self::Neutral => "bg-surface-subtle text-ink-secondary border border-line",
            Self::Success => "bg-success-50 text-success-600 border border-success-600/15",
            Self::Warning => "bg-warning-50 text-warning-600 border border-warning-600/15",
            Self::Outline => "bg-surface text-ink-secondary border border-line-strong",
        }
    }
}

#[component]
pub fn Badge(
    #[prop(optional)] tone: BadgeTone,
    #[prop(optional, into)] class: String,
    children: Children,
) -> impl IntoView {
    let base = "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium leading-none whitespace-nowrap";
    let classes = if class.is_empty() {
        format!("{base} {}", tone.classes())
    } else {
        format!("{base} {} {class}", tone.classes())
    };

    view! {
        <span class=classes>{children()}</span>
    }
}
