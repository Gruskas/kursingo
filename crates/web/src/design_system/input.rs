//! Form input and select primitives tailored for marketplace search and forms.

use leptos::prelude::*;

use crate::design_system::icons::IconChevronDown;

/// Option entry for [`SelectField`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SelectOption {
    pub value: String,
    pub label: String,
}

/// Accessible text input with optional label and leading icon slot.
#[component]
pub fn TextField(
    #[prop(into)] id: String,
    #[prop(optional, into)] name: String,
    #[prop(optional, into)] label: String,
    #[prop(optional, into)] placeholder: String,
    #[prop(optional, into)] r#type: Option<String>,
    #[prop(optional, into)] value: Option<String>,
    #[prop(optional, into)] class: String,
    #[prop(optional)] leading_icon: Option<ViewFn>,
) -> impl IntoView {
    let input_type = r#type.unwrap_or_else(|| "text".to_string());
    let has_icon = leading_icon.is_some();
    let padding_left = if has_icon { "pl-10" } else { "pl-3.5" };
    let input_classes = format!(
        "h-11 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface {padding_left} pr-3.5 text-sm text-ink placeholder:text-ink-muted shadow-xs transition-colors duration-150 hover:border-brand-300 focus:border-brand-500 focus-ring"
    );

    let wrapper_classes = if class.is_empty() {
        "flex flex-col gap-1.5".to_string()
    } else {
        format!("flex flex-col gap-1.5 {class}")
    };

    view! {
        <div class=wrapper_classes>
            {(!label.is_empty()).then(|| view! {
                <label for=id.clone() class="text-xs font-medium text-ink-secondary">
                    {label}
                </label>
            })}
            <div class="relative flex items-center">
                {leading_icon.map(|icon| view! {
                    <span class="pointer-events-none absolute left-3 text-ink-muted flex items-center">
                        {icon.run()}
                    </span>
                })}
                <input
                    id=id
                    name=(!name.is_empty()).then_some(name)
                    type=input_type
                    placeholder=placeholder
                    value=value
                    class=input_classes
                />
            </div>
        </div>
    }
}

/// Accessible native select styled consistently with [`TextField`].
#[component]
pub fn SelectField(
    #[prop(into)] id: String,
    #[prop(optional, into)] name: String,
    #[prop(optional, into)] label: String,
    #[prop(optional, into)] placeholder: String,
    options: Vec<SelectOption>,
    #[prop(optional, into)] class: String,
    #[prop(optional)] leading_icon: Option<ViewFn>,
) -> impl IntoView {
    let has_icon = leading_icon.is_some();
    let padding_left = if has_icon { "pl-10" } else { "pl-3.5" };
    let select_classes = format!(
        "h-11 w-full appearance-none rounded-[var(--radius-control)] border border-line-strong bg-surface {padding_left} pr-9 text-sm text-ink shadow-xs transition-colors duration-150 hover:border-brand-300 focus:border-brand-500 focus-ring cursor-pointer"
    );

    let wrapper_classes = if class.is_empty() {
        "flex flex-col gap-1.5".to_string()
    } else {
        format!("flex flex-col gap-1.5 {class}")
    };

    view! {
        <div class=wrapper_classes>
            {(!label.is_empty()).then(|| view! {
                <label for=id.clone() class="text-xs font-medium text-ink-secondary">
                    {label}
                </label>
            })}
            <div class="relative flex items-center">
                {leading_icon.map(|icon| view! {
                    <span class="pointer-events-none absolute left-3 text-ink-muted flex items-center">
                        {icon.run()}
                    </span>
                })}
                <select
                    id=id
                    name=(!name.is_empty()).then_some(name)
                    class=select_classes
                >
                    {(!placeholder.is_empty()).then(|| view! {
                        <option value="" selected>{placeholder}</option>
                    })}
                    {options.into_iter().map(|opt| view! {
                        <option value=opt.value>{opt.label}</option>
                    }).collect_view()}
                </select>
                <span class="pointer-events-none absolute right-3 text-ink-muted flex items-center">
                    <IconChevronDown class="h-4 w-4"/>
                </span>
            </div>
        </div>
    }
}
