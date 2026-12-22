//! Button and link-button primitives with shared variant and size styling.

use leptos::prelude::*;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum ButtonVariant {
    #[default]
    Primary,
    Secondary,
    Soft,
    Ghost,
}

impl ButtonVariant {
    pub const fn classes(self) -> &'static str {
        match self {
            Self::Primary => {
                "bg-brand-500 text-white shadow-xs hover:bg-brand-600 dark:hover:bg-[#896dff] active:bg-brand-700 dark:active:bg-[#6645f5]"
            }
            Self::Secondary => {
                "bg-surface text-ink border border-line-strong shadow-xs hover:bg-surface-subtle hover:border-brand-300 active:bg-surface-muted"
            }
            Self::Soft => "bg-brand-100 text-brand-700 hover:bg-brand-200 active:bg-brand-200/80",
            Self::Ghost => {
                "bg-transparent text-ink-secondary hover:bg-surface-subtle hover:text-ink active:bg-surface-muted"
            }
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum ButtonSize {
    Sm,
    #[default]
    Md,
    Lg,
}

impl ButtonSize {
    pub const fn classes(self) -> &'static str {
        match self {
            Self::Sm => "h-9 px-3.5 text-sm rounded-[var(--radius-control)] gap-1.5",
            Self::Md => "h-10 px-4 text-sm rounded-[var(--radius-control)] gap-2",
            Self::Lg => "h-12 px-5.5 text-[0.9375rem] rounded-[var(--radius-control)] gap-2",
        }
    }
}

pub fn compose_button_classes(
    variant: ButtonVariant,
    size: ButtonSize,
    full_width: bool,
    extra: &str,
) -> String {
    let base = "inline-flex items-center justify-center whitespace-nowrap font-medium transition-all duration-150 ease-out cursor-pointer focus-ring disabled:pointer-events-none disabled:opacity-50";
    let width = if full_width { "w-full" } else { "" };

    [base, variant.classes(), size.classes(), width, extra]
        .into_iter()
        .filter(|segment| !segment.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

/// Interactive button element.
#[component]
pub fn Button(
    #[prop(optional)] variant: ButtonVariant,
    #[prop(optional)] size: ButtonSize,
    #[prop(optional)] full_width: bool,
    #[prop(optional)] disabled: bool,
    #[prop(optional, into)] r#type: Option<String>,
    #[prop(optional, into)] class: String,
    #[prop(optional, into)] aria_label: Option<String>,
    children: Children,
) -> impl IntoView {
    let classes = compose_button_classes(variant, size, full_width, &class);
    let btn_type = r#type.unwrap_or_else(|| "button".to_string());

    view! {
        <button
            type=btn_type
            disabled=disabled
            aria-label=aria_label
            class=classes
        >
            {children()}
        </button>
    }
}

/// Anchor styled identically to [`Button`] for navigation CTAs.
#[component]
pub fn LinkButton(
    #[prop(into)] href: String,
    #[prop(optional)] variant: ButtonVariant,
    #[prop(optional)] size: ButtonSize,
    #[prop(optional)] full_width: bool,
    #[prop(optional, into)] class: String,
    children: Children,
) -> impl IntoView {
    let classes = compose_button_classes(variant, size, full_width, &class);

    view! {
        <a href=href class=classes>
            {children()}
        </a>
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn composes_primary_button_classes() {
        let classes = compose_button_classes(ButtonVariant::Primary, ButtonSize::Md, false, "");
        assert!(classes.contains("bg-brand-500"));
        assert!(classes.contains("h-10"));
        assert!(!classes.contains("w-full"));
    }

    #[test]
    fn appends_full_width_and_custom_classes() {
        let classes =
            compose_button_classes(ButtonVariant::Secondary, ButtonSize::Lg, true, "mt-4");
        assert!(classes.contains("border-line-strong"));
        assert!(classes.contains("w-full"));
        assert!(classes.ends_with("mt-4"));
    }
}
