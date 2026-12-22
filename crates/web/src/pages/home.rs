//! Public landing page composed from modular marketplace sections.

use leptos::prelude::*;

use crate::components::footer::Footer;
use crate::components::hero::HeroSection;
use crate::components::navbar::Navbar;
use crate::components::sections::{
    BenefitsSection, CategoriesSection, CtaSection, FeaturedSection, HowItWorksSection,
    NearbySection, RecommendedSection,
};

#[component]
pub fn HomePage() -> impl IntoView {
    view! {
        <div class="min-h-screen flex flex-col bg-canvas">
            <Navbar/>
            <main class="flex-1">
                <HeroSection/>
                <CategoriesSection/>
                <FeaturedSection/>
                <RecommendedSection/>
                <NearbySection/>
                <HowItWorksSection/>
                <BenefitsSection/>
                <CtaSection/>
            </main>
            <Footer/>
        </div>
    }
}
