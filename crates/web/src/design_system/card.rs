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

fn has_custom_bg(class: &str) -> bool {
    class.split_whitespace().any(|token| {
        token.starts_with("bg-") && !token.starts_with("bg-clip-") && !token.starts_with("bg-origin-")
    })
}

fn has_custom_border_color(class: &str) -> bool {
    class.split_whitespace().any(|token| {
        if let Some(rest) = token.strip_prefix("border-") {
            !matches!(
                rest,
                "0" | "2" | "4" | "8" | "x" | "y" | "t" | "r" | "b" | "l" | "s" | "e"
                    | "solid" | "dashed" | "dotted" | "double" | "hidden" | "none"
                    | "collapse" | "separate"
            ) && !rest.starts_with("x-")
                && !rest.starts_with("y-")
                && !rest.starts_with("t-")
                && !rest.starts_with("r-")
                && !rest.starts_with("b-")
                && !rest.starts_with("l-")
                && !rest.starts_with("spacing-")
        } else {
            false
        }
    })
}

#[component]
pub fn Card(
    #[prop(optional)] padding: CardPadding,
    #[prop(optional)] interactive: bool,
    #[prop(optional, into)] class: String,
    children: Children,
) -> impl IntoView {
    let bg = if has_custom_bg(&class) { "" } else { "bg-surface" };
    let border_color = if has_custom_border_color(&class) {
        ""
    } else {
        "border-line"
    };
    let hover = if interactive {
        "transition-all duration-200 ease-out hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-card-hover"
    } else {
        ""
    };

    let classes = [
        "rounded-[var(--radius-card)] border shadow-card",
        bg,
        border_color,
        padding.classes(),
        hover,
        &class,
    ]
    .into_iter()
    .filter(|segment| !segment.is_empty())
    .collect::<Vec<_>>()
    .join(" ");

    view! {
        <div class=classes>{children()}</div>
    }
}
