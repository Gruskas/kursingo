'use client';

import { useEffect, useRef, useState } from 'react';

import { Footer } from '@/components/Footer';
import { HeroSection } from '@/components/HeroSection';
import {
  BecomeOrganizerSection,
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
import { OrganizerHomeView } from '@/components/organizer/OrganizerHomeView';
import { getJson } from '@/lib/api';
import type { ActivityListResponse, ActivitySummary, CategorySummary } from '@/lib/types';
import { useHomeParallax } from '@/lib/useHomeParallax';
import { useAuth } from '@/providers/AuthProvider';

function ClientHomeView() {
  const stageRef = useRef<HTMLDivElement>(null);

  const [categories, setCategories] = useState<CategorySummary[]>([]);
  const [activities, setActivities] = useState<ActivitySummary[]>([]);
  const [availableCities, setAvailableCities] = useState<string[]>([]);
  const [totalActivities, setTotalActivities] = useState<number>(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();

    Promise.all([
      getJson<CategorySummary[]>('/api/v1/categories', { signal: controller.signal }),
      getJson<ActivityListResponse>('/api/v1/activities?per_page=24', {
        signal: controller.signal,
      }),
    ])
      .then(([cats, list]) => {
        setCategories(cats);
        setActivities(list.items);
        setAvailableCities(list.available_cities);
        setTotalActivities(list.total);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return;
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, []);

  useHomeParallax(stageRef, `${loading ? 0 : 1}-${categories.length}-${activities.length}`);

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
        <HeroSection
          categories={categories}
          totalActivities={totalActivities}
          loading={loading}
        />
        <CategoriesSection categories={categories} loading={loading} />
        <FeaturedSection activities={activities} loading={loading} />
        <RecommendedSection activities={activities} loading={loading} />
        <NearbySection
          activities={activities}
          availableCities={availableCities}
          loading={loading}
        />
        <HowItWorksSection />
        <BenefitsSection activities={activities} />
        <CtaSection />
        <BecomeOrganizerSection />
      </main>
      <div className="relative z-10">
        <Footer />
      </div>
    </div>
  );
}

export default function HomePage() {
  const auth = useAuth();

  if (auth.loaded && auth.isLoggedIn && auth.isOrganizerMode && auth.hasOrganizerAccess) {
    return <OrganizerHomeView />;
  }

  return <ClientHomeView />;
}
