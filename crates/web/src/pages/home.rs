//! Public landing page composed from modular marketplace sections.

use leptos::prelude::*;

use crate::components::footer::Footer;
use crate::components::hero::HeroSection;
use crate::components::navbar::Navbar;
use crate::components::parallax_backdrop::{
    HomeParallaxBackdrop, HomeParallaxMedallions, ScrollProgressBar,
};
use crate::components::sections::{
    BenefitsSection, CategoriesSection, CtaSection, FeaturedSection, HowItWorksSection,
    NearbySection, RecommendedSection,
};
use crate::parallax::use_home_parallax;

#[component]
pub fn HomePage() -> impl IntoView {
    use_home_parallax();

    view! {
        <div
            data-parallax-stage=""
            class="home-parallax-page relative min-h-screen flex flex-col bg-canvas overflow-x-clip"
        >
            <ScrollProgressBar/>
            <HomeParallaxBackdrop/>
            <HomeParallaxMedallions/>
            <Navbar/>
            <main class="relative z-10 flex-1">
                <HeroSection/>
                <CategoriesSection/>
                <FeaturedSection/>
                <RecommendedSection/>
                <NearbySection/>
                <HowItWorksSection/>
                <BenefitsSection/>
                <CtaSection/>
            </main>
            <div class="relative z-10">
                <Footer/>
            </div>
        </div>
    }
}
