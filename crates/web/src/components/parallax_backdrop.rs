//! Multi-layer parallax background composed of separate floating atmospheric orbs,
//! geometric architectural accents, and crisp floating Kursingo activity medallions.

use leptos::prelude::*;

use crate::design_system::{
    IconActivity, IconCalendar, IconCode, IconDumbbell, IconGlobe, IconMusic, IconPalette,
    IconSparkles, IconUtensils,
};

/// Subtle top-of-viewport hairline progress indicator driven smoothly on scroll.
#[component]
pub fn ScrollProgressBar() -> impl IntoView {
    view! {
        <div
            aria-hidden="true"
            class="pointer-events-none fixed inset-x-0 top-0 z-50 h-[2.5px] bg-transparent"
        >
            <div
                data-scroll-progress=""
                class="h-full w-full origin-left scale-x-0 bg-gradient-to-r from-brand-500 via-brand-400 to-indigo-400 dark:from-brand-500 dark:via-brand-400 dark:to-violet-300 opacity-90 will-change-transform"
            />
        </div>
    }
}

/// Behind-content multi-depth parallax layer (ambient aurora orbs + architectural geometry).
#[component]
pub fn HomeParallaxBackdrop() -> impl IntoView {
    view! {
        <div
            aria-hidden="true"
            class="pointer-events-none absolute inset-0 z-[1] overflow-hidden select-none"
        >
            // =================================================================
            // PLANE 1 — FAR AMBIENT AURORA ORBS (calibrated for crisp light & dark depth)
            // =================================================================

            // Top-left hero violet glow
            <div
                data-parallax-el=""
                data-parallax-speed="0.24"
                data-parallax-x="-0.03"
                class="parallax-el absolute -left-28 top-[1.5%] h-[32rem] w-[32rem] rounded-full bg-[radial-gradient(circle,rgba(109,74,255,0.30)_0%,rgba(139,92,246,0.12)_48%,transparent_72%)] dark:bg-[radial-gradient(circle,rgba(120,88,255,0.28)_0%,rgba(120,88,255,0.09)_46%,transparent_72%)] blur-2xl"
            />

            // Upper-right categories/featured indigo-sky glow
            <div
                data-parallax-el=""
                data-parallax-speed="0.30"
                data-parallax-x="0.04"
                class="parallax-el absolute -right-36 top-[14%] h-[36rem] w-[36rem] rounded-full bg-[radial-gradient(circle,rgba(99,102,241,0.26)_0%,rgba(56,189,248,0.11)_48%,transparent_74%)] dark:bg-[radial-gradient(circle,rgba(99,102,241,0.24)_0%,rgba(120,88,255,0.08)_48%,transparent_72%)] blur-3xl"
            />

            // Mid-left recommended/nearby lavender-orchid glow
            <div
                data-parallax-el=""
                data-parallax-speed="0.26"
                data-parallax-x="0.035"
                class="parallax-el absolute -left-32 top-[41%] h-[36rem] w-[36rem] rounded-full bg-[radial-gradient(circle,rgba(139,92,246,0.28)_0%,rgba(232,121,249,0.10)_50%,transparent_74%)] dark:bg-[radial-gradient(circle,rgba(139,92,246,0.24)_0%,rgba(217,70,239,0.07)_50%,transparent_74%)] blur-3xl"
            />

            // Lower-right how-it-works / benefits violet-sky glow
            <div
                data-parallax-el=""
                data-parallax-speed="0.32"
                data-parallax-x="-0.035"
                class="parallax-el absolute -right-28 top-[66%] h-[36rem] w-[36rem] rounded-full bg-[radial-gradient(circle,rgba(109,74,255,0.28)_0%,rgba(56,189,248,0.12)_50%,transparent_74%)] dark:bg-[radial-gradient(circle,rgba(120,88,255,0.26)_0%,rgba(56,189,248,0.08)_48%,transparent_72%)] blur-3xl"
            />

            // Bottom-left CTA glow
            <div
                data-parallax-el=""
                data-parallax-speed="0.20"
                data-parallax-x="0.025"
                class="parallax-el absolute left-[4%] top-[85%] h-[28rem] w-[28rem] rounded-full bg-[radial-gradient(circle,rgba(109,74,255,0.26)_0%,rgba(157,138,255,0.11)_50%,transparent_72%)] dark:bg-[radial-gradient(circle,rgba(120,88,255,0.24)_0%,rgba(167,150,255,0.07)_50%,transparent_72%)] blur-2xl"
            />

            // =================================================================
            // PLANE 2 — ARCHITECTURAL GEOMETRY (crisp rings, dot grids, frames)
            // =================================================================

            // Hero right concentric orbital rings
            <svg
                data-parallax-el=""
                data-parallax-speed="0.18"
                data-parallax-x="-0.02"
                data-parallax-rotate="16"
                class="parallax-el absolute -right-20 top-[2%] h-[22rem] w-[22rem] text-brand-500/38 dark:text-brand-400/22 hidden sm:block"
                viewBox="0 0 320 320"
                fill="none"
            >
                <circle cx="160" cy="160" r="148" stroke="currentColor" stroke-width="1.35" stroke-dasharray="6 8"/>
                <circle cx="160" cy="160" r="108" stroke="currentColor" stroke-width="1.25" stroke-opacity="0.75"/>
                <circle cx="160" cy="160" r="64" stroke="currentColor" stroke-width="1.25" stroke-dasharray="3 6" stroke-opacity="0.65"/>
                <circle cx="268" cy="160" r="4.5" fill="currentColor" fill-opacity="0.8"/>
                <circle cx="96" cy="70" r="3.5" fill="currentColor" fill-opacity="0.65"/>
            </svg>

            // Categories left architectural dot grid
            <svg
                data-parallax-el=""
                data-parallax-speed="0.22"
                data-parallax-x="0.025"
                class="parallax-el absolute left-4 lg:left-8 top-[14%] h-44 w-44 text-brand-500/42 dark:text-brand-400/24 hidden md:block"
                viewBox="0 0 160 160"
                fill="none"
            >
                <pattern id="kurs-dots-1" x="0" y="0" width="20" height="20" patternUnits="userSpaceOnUse">
                    <circle cx="3" cy="3" r="1.9" fill="currentColor"/>
                </pattern>
                <rect width="160" height="160" fill="url(#kurs-dots-1)"/>
            </svg>

            // Featured right tilted glass geometric frame
            <div
                data-parallax-el=""
                data-parallax-speed="0.28"
                data-parallax-x="-0.03"
                data-parallax-rotate="-24"
                class="parallax-el absolute right-[2%] top-[26.5%] h-36 w-36 rounded-[2rem] border border-brand-400/50 dark:border-brand-400/24 bg-gradient-to-br from-brand-200/50 via-brand-100/25 to-transparent dark:from-brand-500/12 dark:via-transparent shadow-xs hidden lg:block"
            />

            // Recommended left sweeping orbital ring
            <svg
                data-parallax-el=""
                data-parallax-speed="0.21"
                data-parallax-x="0.025"
                data-parallax-rotate="-18"
                class="parallax-el absolute -left-24 top-[39%] h-[24rem] w-[24rem] text-brand-500/35 dark:text-brand-400/20 hidden sm:block"
                viewBox="0 0 360 360"
                fill="none"
            >
                <circle cx="180" cy="180" r="164" stroke="currentColor" stroke-width="1.35"/>
                <circle cx="180" cy="180" r="118" stroke="currentColor" stroke-width="1.25" stroke-dasharray="5 9"/>
                <circle cx="180" cy="16" r="4.5" fill="currentColor" fill-opacity="0.8"/>
            </svg>

            // Nearby right architectural dot grid
            <svg
                data-parallax-el=""
                data-parallax-speed="0.24"
                data-parallax-x="-0.02"
                class="parallax-el absolute right-4 lg:right-10 top-[53%] h-48 w-40 text-brand-500/40 dark:text-brand-400/22 hidden md:block"
                viewBox="0 0 140 180"
                fill="none"
            >
                <pattern id="kurs-dots-2" x="0" y="0" width="20" height="20" patternUnits="userSpaceOnUse">
                    <circle cx="3" cy="3" r="1.9" fill="currentColor"/>
                </pattern>
                <rect width="140" height="180" fill="url(#kurs-dots-2)"/>
            </svg>

            // Benefits left geometric diamond frame
            <div
                data-parallax-el=""
                data-parallax-speed="0.27"
                data-parallax-x="0.03"
                data-parallax-rotate="28"
                class="parallax-el absolute left-[2.5%] top-[69%] h-32 w-32 rounded-[1.75rem] border border-brand-400/48 dark:border-brand-400/24 bg-gradient-to-tr from-brand-200/48 via-brand-100/20 to-transparent dark:from-brand-500/14 dark:via-transparent shadow-xs hidden lg:block"
            />

            // Benefits / CTA right concentric rings
            <svg
                data-parallax-el=""
                data-parallax-speed="0.19"
                data-parallax-x="-0.02"
                data-parallax-rotate="14"
                class="parallax-el absolute -right-20 top-[81%] h-[20rem] w-[20rem] text-brand-500/35 dark:text-brand-400/20 hidden sm:block"
                viewBox="0 0 300 300"
                fill="none"
            >
                <circle cx="150" cy="150" r="136" stroke="currentColor" stroke-width="1.35" stroke-dasharray="4 7"/>
                <circle cx="150" cy="150" r="92" stroke="currentColor" stroke-width="1.25"/>
            </svg>

            // Clean editorial 4-point sparkle accents in open margins (no stray micro-dots)
            <svg
                data-parallax-el=""
                data-parallax-speed="-0.22"
                data-parallax-rotate="35"
                class="parallax-el absolute left-[10%] top-[9.5%] h-6 w-6 text-brand-500/50 dark:text-brand-400/45 hidden md:block"
                viewBox="0 0 24 24"
                fill="currentColor"
            >
                <path d="M12 2L14.3 9.7L22 12L14.3 14.3L12 22L9.7 14.3L2 12L9.7 9.7L12 2Z"/>
            </svg>
            <svg
                data-parallax-el=""
                data-parallax-speed="0.34"
                data-parallax-rotate="-30"
                class="parallax-el absolute right-[9%] top-[34%] h-5 w-5 text-brand-500/45 dark:text-brand-400/45 hidden lg:block"
                viewBox="0 0 24 24"
                fill="currentColor"
            >
                <path d="M12 2L14.3 9.7L22 12L14.3 14.3L12 22L9.7 14.3L2 12L9.7 9.7L12 2Z"/>
            </svg>
            <svg
                data-parallax-el=""
                data-parallax-speed="-0.20"
                data-parallax-rotate="40"
                class="parallax-el absolute left-[8%] top-[61.5%] h-5 w-5 text-brand-500/45 dark:text-brand-400/45 hidden lg:block"
                viewBox="0 0 24 24"
                fill="currentColor"
            >
                <path d="M12 2L14.3 9.7L22 12L14.3 14.3L12 22L9.7 14.3L2 12L9.7 9.7L12 2Z"/>
            </svg>
            <svg
                data-parallax-el=""
                data-parallax-speed="0.30"
                data-parallax-rotate="-35"
                class="parallax-el absolute right-[10%] top-[88%] h-6 w-6 text-brand-500/48 dark:text-brand-400/45 hidden md:block"
                viewBox="0 0 24 24"
                fill="currentColor"
            >
                <path d="M12 2L14.3 9.7L22 12L14.3 14.3L12 22L9.7 14.3L2 12L9.7 9.7L12 2Z"/>
            </svg>
        </div>
    }
}

/// Separate floating thematic background motifs placed cleanly in the outer margins behind
/// content so they add depth without looking like clickable buttons or pills.
#[component]
pub fn HomeParallaxMedallions() -> impl IntoView {
    view! {
        <div
            aria-hidden="true"
            class="pointer-events-none absolute inset-0 z-[2] overflow-hidden select-none"
        >
            // 1. Hero — left Music motif
            <div
                data-parallax-el=""
                data-parallax-speed="-0.16"
                data-parallax-x="0.015"
                data-parallax-rotate="-12"
                class="parallax-el parallax-motif absolute left-[2.5%] 2xl:left-[4.5%] top-[4.5%] hidden xl:flex"
            >
                <span class="parallax-motif-icon">
                    <IconMusic class="h-5 w-5"/>
                </span>
                <span class="parallax-motif-line"/>
                <span class="parallax-motif-label">"Muzyka"</span>
            </div>

            // 2. Hero — right Sport motif
            <div
                data-parallax-el=""
                data-parallax-speed="0.32"
                data-parallax-x="-0.015"
                data-parallax-rotate="11"
                class="parallax-el parallax-motif absolute right-[2.5%] 2xl:right-[4.5%] top-[7%] hidden xl:flex"
            >
                <span class="parallax-motif-label">"Sport"</span>
                <span class="parallax-motif-line rotate-180"/>
                <span class="parallax-motif-icon">
                    <IconDumbbell class="h-5 w-5"/>
                </span>
            </div>

            // 3. Categories — right Art/Ceramics motif
            <div
                data-parallax-el=""
                data-parallax-speed="-0.14"
                data-parallax-x="-0.01"
                data-parallax-rotate="-10"
                class="parallax-el parallax-motif absolute right-5 2xl:right-[3%] top-[19.5%] hidden min-[1380px]:flex"
            >
                <span class="parallax-motif-label hidden 2xl:inline">"Ceramika"</span>
                <span class="parallax-motif-line hidden 2xl:block rotate-180"/>
                <span class="parallax-motif-icon">
                    <IconPalette class="h-5 w-5"/>
                </span>
            </div>

            // 4. Featured — left Languages motif
            <div
                data-parallax-el=""
                data-parallax-speed="0.34"
                data-parallax-x="0.01"
                data-parallax-rotate="12"
                class="parallax-el parallax-motif absolute left-5 2xl:left-[3%] top-[29.5%] hidden min-[1380px]:flex"
            >
                <span class="parallax-motif-icon">
                    <IconGlobe class="h-5 w-5"/>
                </span>
                <span class="parallax-motif-line hidden 2xl:block"/>
                <span class="parallax-motif-label hidden 2xl:inline">"Języki"</span>
            </div>

            // 5. Recommended — right Coding motif
            <div
                data-parallax-el=""
                data-parallax-speed="-0.16"
                data-parallax-x="-0.01"
                data-parallax-rotate="10"
                class="parallax-el parallax-motif absolute right-5 2xl:right-[3%] top-[42.5%] hidden min-[1380px]:flex"
            >
                <span class="parallax-motif-label hidden 2xl:inline">"Kodowanie"</span>
                <span class="parallax-motif-line hidden 2xl:block rotate-180"/>
                <span class="parallax-motif-icon">
                    <IconCode class="h-5 w-5"/>
                </span>
            </div>

            // 6. Nearby — left Dance motif
            <div
                data-parallax-el=""
                data-parallax-speed="0.30"
                data-parallax-x="0.01"
                data-parallax-rotate="-12"
                class="parallax-el parallax-motif absolute left-5 2xl:left-[3%] top-[55%] hidden min-[1380px]:flex"
            >
                <span class="parallax-motif-icon">
                    <IconActivity class="h-5 w-5"/>
                </span>
                <span class="parallax-motif-line hidden 2xl:block"/>
                <span class="parallax-motif-label hidden 2xl:inline">"Taniec"</span>
            </div>

            // 7. HowItWorks — right Culinary motif
            <div
                data-parallax-el=""
                data-parallax-speed="-0.14"
                data-parallax-x="-0.01"
                data-parallax-rotate="13"
                class="parallax-el parallax-motif absolute right-5 2xl:right-[3%] top-[66%] hidden min-[1380px]:flex"
            >
                <span class="parallax-motif-label hidden 2xl:inline">"Warsztaty"</span>
                <span class="parallax-motif-line hidden 2xl:block rotate-180"/>
                <span class="parallax-motif-icon">
                    <IconUtensils class="h-5 w-5"/>
                </span>
            </div>

            // 8. Benefits — left Calendar motif
            <div
                data-parallax-el=""
                data-parallax-speed="0.28"
                data-parallax-x="0.01"
                data-parallax-rotate="-10"
                class="parallax-el parallax-motif absolute left-5 2xl:left-[3%] top-[78.5%] hidden min-[1380px]:flex"
            >
                <span class="parallax-motif-icon">
                    <IconCalendar class="h-5 w-5"/>
                </span>
                <span class="parallax-motif-line hidden 2xl:block"/>
                <span class="parallax-motif-label hidden 2xl:inline">"Harmonogram"</span>
            </div>

            // 9. CTA — right Sparkles motif
            <div
                data-parallax-el=""
                data-parallax-speed="-0.14"
                data-parallax-x="-0.01"
                data-parallax-rotate="14"
                class="parallax-el parallax-motif absolute right-5 2xl:right-[3%] top-[89%] hidden min-[1380px]:flex"
            >
                <span class="parallax-motif-label hidden 2xl:inline">"Nowe pasje"</span>
                <span class="parallax-motif-line hidden 2xl:block rotate-180"/>
                <span class="parallax-motif-icon">
                    <IconSparkles class="h-5 w-5"/>
                </span>
            </div>
        </div>
    }
}
