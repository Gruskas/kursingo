//! Reusable UI primitives implementing the Kursingo visual design system.

pub mod badge;
pub mod button;
pub mod card;
pub mod icons;
pub mod input;
pub mod layout;

pub use badge::{Badge, BadgeTone};
pub use button::{Button, ButtonSize, ButtonVariant, LinkButton};
pub use card::{Card, CardPadding};
pub use icons::{
    BrandMark, IconActivity, IconArrowLeft, IconArrowRight, IconCalendar, IconCheck,
    IconCheckCircle, IconChevronDown, IconClock, IconCode, IconDumbbell, IconGlobe, IconGrid,
    IconHeart, IconLayers, IconMapPin, IconMenu, IconMessage, IconMoon, IconMusic, IconPalette,
    IconSearch, IconSend, IconShieldCheck, IconSmile,
    IconSparkles, IconStar, IconSun, IconSwitchHorizontal, IconTrash, IconUpload, IconUsers,
    IconUtensils, IconX,
};
pub use input::{SelectField, SelectOption, TextField};
pub use layout::{Container, HeadingAlign, Section, SectionHeading, SectionSurface};
