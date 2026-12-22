//! Card container primitive with hairline border and optional hover elevation.

use leptos::prelude::*;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum CardPadding {
    None,
    Sm,
    #[default]
    Md,
    Lg,
}

impl CardPadding {
    pub const fn classes(self) -> &'static str {
        match self {
            Self::None => "",
            Self::Sm => "p-4",
            Self::Md => "p-5 sm:p-6",
            Self::Lg => "p-6 sm:p-8",
        }
    }
}

#[component]
pub fn Card(
    #[prop(optional)] padding: CardPadding,
    #[prop(optional)] interactive: bool,
    #[prop(optional, into)] class: String,
    children: Children,
) -> impl IntoView {
    let base = "rounded-[var(--radius-card)] bg-surface border border-line shadow-card";
    let hover = if interactive {
        "transition-all duration-200 ease-out hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-card-hover"
    } else {
        ""
    };

    let classes = [base, padding.classes(), hover, &class]
        .into_iter()
        .filter(|segment| !segment.is_empty())
        .collect::<Vec<_>>()
        .join(" ");

    view! {
        <div class=classes>{children()}</div>
    }
}
