'use client';

import { useRef } from 'react';

import { Footer } from '@/components/Footer';
import { HeroSection } from '@/components/HeroSection';
import {
  BenefitsSection,
  CategoriesSection,
  CtaSection,
  FeaturedSection,
  HowItWorksSection,
  NearbySection,
  RecommendedSection,
} from '@/components/HomeSections';
import { Navbar } from '@/components/Navbar';
import {
  HomeParallaxBackdrop,
  HomeParallaxMedallions,
  ScrollProgressBar,
} from '@/components/ParallaxBackdrop';
import { useHomeParallax } from '@/lib/useHomeParallax';

export default function HomePage() {
  const stageRef = useRef<HTMLDivElement>(null);
  useHomeParallax(stageRef);

  return (
    <div
      ref={stageRef}
      data-parallax-stage=""
      className="home-parallax-page relative min-h-screen flex flex-col bg-canvas overflow-x-clip"
    >
      <ScrollProgressBar />
      <HomeParallaxBackdrop />
      <HomeParallaxMedallions />
      <Navbar />
      <main className="relative z-10 flex-1">
        <HeroSection />
        <CategoriesSection />
        <FeaturedSection />
        <RecommendedSection />
        <NearbySection />
        <HowItWorksSection />
        <BenefitsSection />
        <CtaSection />
      </main>
      <div className="relative z-10">
        <Footer />
      </div>
    </div>
  );
}
