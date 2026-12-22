//! Layout primitives for consistent page width, spacing rhythm, and headings.

use leptos::prelude::*;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum SectionSurface {
    #[default]
    Canvas,
    White,
    Tint,
}

impl SectionSurface {
    pub const fn classes(self) -> &'static str {
        match self {
            Self::Canvas => "bg-canvas",
            Self::White => "bg-surface",
            Self::Tint => "bg-brand-50",
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum HeadingAlign {
    #[default]
    Left,
    Center,
}

/// Centered max-width container with responsive horizontal padding.
#[component]
pub fn Container(#[prop(optional, into)] class: String, children: Children) -> impl IntoView {
    let classes = if class.is_empty() {
        "container-page".to_string()
    } else {
        format!("container-page {class}")
    };

    view! { <div class=classes>{children()}</div> }
}

/// Vertical section wrapper enforcing consistent rhythm and surface contrast.
#[component]
pub fn Section(
    #[prop(optional)] surface: SectionSurface,
    #[prop(optional)] id: &'static str,
    #[prop(optional, into)] class: String,
    children: Children,
) -> impl IntoView {
    let base = "py-16 sm:py-20 lg:py-24";
    let classes = if class.is_empty() {
        format!("{} {base}", surface.classes())
    } else {
        format!("{} {base} {class}", surface.classes())
    };

    view! {
        <section id=(!id.is_empty()).then_some(id) class=classes>
            <Container>{children()}</Container>
        </section>
    }
}

/// Consistent section heading block with optional eyebrow label and subtitle.
#[component]
pub fn SectionHeading(
    #[prop(into)] title: String,
    #[prop(optional, into)] subtitle: String,
    #[prop(optional, into)] eyebrow: String,
    #[prop(optional)] align: HeadingAlign,
) -> impl IntoView {
    let wrapper_class = match align {
        HeadingAlign::Left => "max-w-2xl",
        HeadingAlign::Center => "mx-auto max-w-2xl text-center",
    };

    view! {
        <div class=wrapper_class>
            {(!eyebrow.is_empty()).then(|| view! {
                <p class="mb-2.5 text-xs font-semibold uppercase tracking-[0.08em] text-brand-600">
                    {eyebrow}
                </p>
            })}
            <h2 class="font-display text-2xl font-semibold tracking-[-0.02em] text-ink sm:text-3xl lg:text-[2.125rem] lg:leading-[1.2]">
                {title}
            </h2>
            {(!subtitle.is_empty()).then(|| view! {
                <p class="mt-3 text-base leading-relaxed text-ink-secondary">
                    {subtitle}
                </p>
            })}
        </div>
    }
}
