//! Multi-layer parallax background composed of separate floating atmospheric orbs,
//! geometric architectural accents, and thematic Kursingo activity medallions.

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

/// Separate multi-depth parallax elements anchored across the homepage canvas.
///
/// Depth planes:
/// 1. Far ambient aurora glows (slow drift, atmospheric color continuity across sections).
/// 2. Mid-plane architectural geometry (dot grids, concentric orbital rings, rounded frames).
/// 3. Near/mid thematic floating activity medallions & micro accents (distinct speeds,
///    gentle diagonal drift, and slight rotation on scroll).
#[component]
pub fn HomeParallaxBackdrop() -> impl IntoView {
    view! {
        <div
            aria-hidden="true"
            class="pointer-events-none absolute inset-0 z-[1] overflow-hidden select-none"
        >
            // =================================================================
            // PLANE 1 — FAR AMBIENT AURORA ORBS (slow vertical & subtle X drift)
            // =================================================================

            // Top-left hero violet glow
            <div
                data-parallax-el=""
                data-parallax-speed="0.24"
                data-parallax-x="-0.03"
                class="parallax-el absolute -left-32 top-[2%] h-[30rem] w-[30rem] rounded-full bg-[radial-gradient(circle,rgba(109,74,255,0.16)_0%,rgba(109,74,255,0.05)_46%,transparent_72%)] dark:bg-[radial-gradient(circle,rgba(120,88,255,0.28)_0%,rgba(120,88,255,0.09)_46%,transparent_72%)] blur-2xl"
            />

            // Upper-right categories/featured indigo-sky glow
            <div
                data-parallax-el=""
                data-parallax-speed="0.30"
                data-parallax-x="0.04"
                class="parallax-el absolute -right-40 top-[15%] h-[34rem] w-[34rem] rounded-full bg-[radial-gradient(circle,rgba(99,102,241,0.14)_0%,rgba(109,74,255,0.05)_48%,transparent_72%)] dark:bg-[radial-gradient(circle,rgba(99,102,241,0.24)_0%,rgba(120,88,255,0.08)_48%,transparent_72%)] blur-3xl"
            />

            // Mid-left recommended/nearby lavender-rose glow
            <div
                data-parallax-el=""
                data-parallax-speed="0.26"
                data-parallax-x="0.035"
                class="parallax-el absolute -left-36 top-[43%] h-[36rem] w-[36rem] rounded-full bg-[radial-gradient(circle,rgba(139,92,246,0.15)_0%,rgba(236,72,153,0.04)_50%,transparent_74%)] dark:bg-[radial-gradient(circle,rgba(139,92,246,0.24)_0%,rgba(217,70,239,0.07)_50%,transparent_74%)] blur-3xl"
            />

            // Lower-right how-it-works / benefits violet glow
            <div
                data-parallax-el=""
                data-parallax-speed="0.32"
                data-parallax-x="-0.035"
                class="parallax-el absolute -right-32 top-[68%] h-[34rem] w-[34rem] rounded-full bg-[radial-gradient(circle,rgba(109,74,255,0.16)_0%,rgba(56,189,248,0.05)_48%,transparent_72%)] dark:bg-[radial-gradient(circle,rgba(120,88,255,0.26)_0%,rgba(56,189,248,0.08)_48%,transparent_72%)] blur-3xl"
            />

            // Bottom-left CTA glow
            <div
                data-parallax-el=""
                data-parallax-speed="0.20"
                data-parallax-x="0.025"
                class="parallax-el absolute left-[6%] top-[87%] h-[26rem] w-[26rem] rounded-full bg-[radial-gradient(circle,rgba(109,74,255,0.14)_0%,rgba(157,138,255,0.05)_50%,transparent_72%)] dark:bg-[radial-gradient(circle,rgba(120,88,255,0.24)_0%,rgba(167,150,255,0.07)_50%,transparent_72%)] blur-2xl"
            />

            // =================================================================
            // PLANE 2 — ARCHITECTURAL GEOMETRY (rings, dot matrices, outlines)
            // =================================================================

            // Hero right concentric orbital rings
            <svg
                data-parallax-el=""
                data-parallax-speed="0.18"
                data-parallax-x="-0.02"
                data-parallax-rotate="16"
                class="parallax-el absolute -right-24 top-[2.5%] h-[22rem] w-[22rem] text-brand-500/20 dark:text-brand-400/20 hidden sm:block"
                viewBox="0 0 320 320"
                fill="none"
            >
                <circle cx="160" cy="160" r="148" stroke="currentColor" stroke-width="1" stroke-dasharray="6 8"/>
                <circle cx="160" cy="160" r="108" stroke="currentColor" stroke-width="1" stroke-opacity="0.7"/>
                <circle cx="160" cy="160" r="64" stroke="currentColor" stroke-width="1" stroke-dasharray="3 6" stroke-opacity="0.6"/>
                <circle cx="268" cy="160" r="4" fill="currentColor" fill-opacity="0.7"/>
                <circle cx="96" cy="70" r="3" fill="currentColor" fill-opacity="0.5"/>
            </svg>

            // Categories left architectural dot grid
            <svg
                data-parallax-el=""
                data-parallax-speed="0.22"
                data-parallax-x="0.025"
                class="parallax-el absolute left-4 lg:left-10 top-[14%] h-44 w-44 text-brand-500/25 dark:text-brand-400/22 hidden md:block"
                viewBox="0 0 160 160"
                fill="none"
            >
                <pattern id="kurs-dots-1" x="0" y="0" width="20" height="20" patternUnits="userSpaceOnUse">
                    <circle cx="3" cy="3" r="1.6" fill="currentColor"/>
                </pattern>
                <rect width="160" height="160" fill="url(#kurs-dots-1)"/>
            </svg>

            // Featured right tilted rounded frame
            <div
                data-parallax-el=""
                data-parallax-speed="0.28"
                data-parallax-x="-0.03"
                data-parallax-rotate="-24"
                class="parallax-el absolute right-[3%] top-[27%] h-36 w-36 rounded-[2rem] border border-brand-400/30 dark:border-brand-400/22 bg-gradient-to-br from-brand-200/20 to-transparent dark:from-brand-500/10 hidden lg:block"
            />

            // Recommended left sweeping orbital ring
            <svg
                data-parallax-el=""
                data-parallax-speed="0.21"
                data-parallax-x="0.025"
                data-parallax-rotate="-18"
                class="parallax-el absolute -left-28 top-[39%] h-[24rem] w-[24rem] text-brand-500/18 dark:text-brand-400/18 hidden sm:block"
                viewBox="0 0 360 360"
                fill="none"
            >
                <circle cx="180" cy="180" r="164" stroke="currentColor" stroke-width="1"/>
                <circle cx="180" cy="180" r="118" stroke="currentColor" stroke-width="1" stroke-dasharray="5 9"/>
                <circle cx="180" cy="16" r="4" fill="currentColor" fill-opacity="0.7"/>
            </svg>

            // Nearby right architectural dot grid
            <svg
                data-parallax-el=""
                data-parallax-speed="0.24"
                data-parallax-x="-0.02"
                class="parallax-el absolute right-6 lg:right-12 top-[53%] h-48 w-40 text-brand-500/22 dark:text-brand-400/20 hidden md:block"
                viewBox="0 0 140 180"
                fill="none"
            >
                <pattern id="kurs-dots-2" x="0" y="0" width="20" height="20" patternUnits="userSpaceOnUse">
                    <circle cx="3" cy="3" r="1.6" fill="currentColor"/>
                </pattern>
                <rect width="140" height="180" fill="url(#kurs-dots-2)"/>
            </svg>

            // How it works / Benefits left geometric diamond ring
            <div
                data-parallax-el=""
                data-parallax-speed="0.27"
                data-parallax-x="0.03"
                data-parallax-rotate="28"
                class="parallax-el absolute left-[3.5%] top-[69%] h-32 w-32 rounded-[1.75rem] border border-brand-400/28 dark:border-brand-400/22 bg-gradient-to-tr from-brand-100/35 to-transparent dark:from-brand-500/12 hidden lg:block"
            />

            // Benefits / CTA right concentric rings
            <svg
                data-parallax-el=""
                data-parallax-speed="0.19"
                data-parallax-x="-0.02"
                data-parallax-rotate="14"
                class="parallax-el absolute -right-24 top-[81%] h-[20rem] w-[20rem] text-brand-500/18 dark:text-brand-400/18 hidden sm:block"
                viewBox="0 0 300 300"
                fill="none"
            >
                <circle cx="150" cy="150" r="136" stroke="currentColor" stroke-width="1" stroke-dasharray="4 7"/>
                <circle cx="150" cy="150" r="92" stroke="currentColor" stroke-width="1"/>
            </svg>

            // =================================================================
            // PLANE 3 — SEPARATE FLOATING THEMATIC ACTIVITY MEDALLIONS
            // Positioned on the flanks with distinct speeds & gentle tilt so
            // scrolling reveals depth without obstructing central content.
            // =================================================================

            // 1. Hero — top-left Music medallion (counter-parallax / closer plane)
            <div
                data-parallax-el=""
                data-parallax-speed="-0.16"
                data-parallax-x="0.02"
                data-parallax-rotate="-14"
                class="parallax-el parallax-medallion absolute left-[3%] xl:left-[6%] top-[4.5%] hidden md:flex"
            >
                <IconMusic class="h-5 w-5 text-brand-600 dark:text-brand-400"/>
                <span class="text-xs font-semibold text-ink/80">"Muzyka"</span>
            </div>

            // 2. Hero — upper-right Sport medallion (deeper plane)
            <div
                data-parallax-el=""
                data-parallax-speed="0.34"
                data-parallax-x="-0.025"
                data-parallax-rotate="12"
                class="parallax-el parallax-medallion absolute right-[3%] xl:right-[6%] top-[7.5%] hidden md:flex"
            >
                <IconDumbbell class="h-5 w-5 text-brand-600 dark:text-brand-400"/>
                <span class="text-xs font-semibold text-ink/80">"Sport"</span>
            </div>

            // 3. Categories — right Art/Ceramics medallion (near plane)
            <div
                data-parallax-el=""
                data-parallax-speed="-0.14"
                data-parallax-x="-0.02"
                data-parallax-rotate="-10"
                class="parallax-el parallax-medallion absolute right-[1.25%] 2xl:right-[4%] top-[19.5%] hidden xl:flex"
            >
                <IconPalette class="h-4 w-4 text-brand-600 dark:text-brand-400"/>
                <span class="text-xs font-semibold text-ink/80">"Ceramika"</span>
            </div>

            // 4. Featured — left Languages medallion (deep plane)
            <div
                data-parallax-el=""
                data-parallax-speed="0.36"
                data-parallax-x="0.02"
                data-parallax-rotate="14"
                class="parallax-el parallax-medallion absolute left-[1.25%] 2xl:left-[4%] top-[29.5%] hidden xl:flex"
            >
                <IconGlobe class="h-4 w-4 text-brand-600 dark:text-brand-400"/>
                <span class="text-xs font-semibold text-ink/80">"Języki"</span>
            </div>

            // 5. Recommended — right Coding medallion (near plane)
            <div
                data-parallax-el=""
                data-parallax-speed="-0.18"
                data-parallax-x="-0.025"
                data-parallax-rotate="11"
                class="parallax-el parallax-medallion absolute right-[1.25%] 2xl:right-[4%] top-[42.5%] hidden xl:flex"
            >
                <IconCode class="h-4 w-4 text-brand-600 dark:text-brand-400"/>
                <span class="text-xs font-semibold text-ink/80">"Kodowanie"</span>
            </div>

            // 6. Nearby — left Dance/Activity medallion (deep plane)
            <div
                data-parallax-el=""
                data-parallax-speed="0.32"
                data-parallax-x="0.03"
                data-parallax-rotate="-13"
                class="parallax-el parallax-medallion absolute left-[1.25%] 2xl:left-[4%] top-[55%] hidden xl:flex"
            >
                <IconActivity class="h-4 w-4 text-brand-600 dark:text-brand-400"/>
                <span class="text-xs font-semibold text-ink/80">"Taniec"</span>
            </div>

            // 7. HowItWorks — right Culinary medallion (near plane)
            <div
                data-parallax-el=""
                data-parallax-speed="-0.15"
                data-parallax-x="-0.02"
                data-parallax-rotate="15"
                class="parallax-el parallax-medallion absolute right-[1.25%] 2xl:right-[4.5%] top-[66%] hidden xl:flex"
            >
                <IconUtensils class="h-4 w-4 text-brand-600 dark:text-brand-400"/>
                <span class="text-xs font-semibold text-ink/80">"Warsztaty"</span>
            </div>

            // 8. Benefits — left Calendar medallion (deep plane)
            <div
                data-parallax-el=""
                data-parallax-speed="0.30"
                data-parallax-x="0.02"
                data-parallax-rotate="-11"
                class="parallax-el parallax-medallion absolute left-[1.25%] 2xl:left-[4%] top-[78.5%] hidden xl:flex"
            >
                <IconCalendar class="h-4 w-4 text-brand-600 dark:text-brand-400"/>
                <span class="text-xs font-semibold text-ink/80">"Harmonogram"</span>
            </div>

            // 9. CTA — right Sparkles medallion (near plane)
            <div
                data-parallax-el=""
                data-parallax-speed="-0.14"
                data-parallax-x="-0.02"
                data-parallax-rotate="16"
                class="parallax-el parallax-medallion absolute right-[3%] xl:right-[6%] top-[89.5%] hidden lg:flex"
            >
                <IconSparkles class="h-5 w-5 text-brand-600 dark:text-brand-400"/>
                <span class="text-xs font-semibold text-ink/80">"Nowe pasje"</span>
            </div>

            // =================================================================
            // PLANE 4 — FOREGROUND MICRO ACCENTS (crisp fast-moving particles)
            // Visible even on smaller viewports near edges for subtle depth cue
            // =================================================================

            <div
                data-parallax-el=""
                data-parallax-speed="-0.26"
                data-parallax-rotate="35"
                class="parallax-el absolute left-[12%] top-[10%] h-3 w-3 rounded-full border-2 border-brand-500/45 dark:border-brand-400/50"
            />
            <div
                data-parallax-el=""
                data-parallax-speed="0.42"
                data-parallax-rotate="-40"
                class="parallax-el absolute right-[13%] top-[23%] h-2.5 w-2.5 rounded-[3px] bg-brand-500/35 dark:bg-brand-400/45 rotate-45"
            />
            <div
                data-parallax-el=""
                data-parallax-speed="-0.28"
                data-parallax-rotate="45"
                class="parallax-el absolute left-[9%] top-[36%] h-3.5 w-3.5 rounded-full bg-brand-400/30 dark:bg-brand-400/35"
            />
            <div
                data-parallax-el=""
                data-parallax-speed="0.44"
                data-parallax-rotate="-30"
                class="parallax-el absolute right-[10%] top-[49%] h-3 w-3 rounded-full border-2 border-brand-500/40 dark:border-brand-400/45"
            />
            <div
                data-parallax-el=""
                data-parallax-speed="-0.24"
                data-parallax-rotate="50"
                class="parallax-el absolute left-[11%] top-[62%] h-2.5 w-2.5 rounded-[3px] bg-brand-500/35 dark:bg-brand-400/40 rotate-45"
            />
            <div
                data-parallax-el=""
                data-parallax-speed="0.38"
                data-parallax-rotate="-35"
                class="parallax-el absolute right-[12%] top-[74%] h-3.5 w-3.5 rounded-full border-2 border-brand-400/45 dark:border-brand-400/45"
            />
            <div
                data-parallax-el=""
                data-parallax-speed="-0.22"
                data-parallax-rotate="30"
                class="parallax-el absolute left-[14%] top-[85%] h-2.5 w-2.5 rounded-full bg-brand-500/30 dark:bg-brand-400/40"
            />
        </div>
    }
}
