'use client';

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';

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
import { getJson } from '@/lib/api';
import type { Locale } from '@/lib/i18n';
import type { ActivityListResponse, ActivitySummary, CategorySummary } from '@/lib/types';
import { useHomeParallax } from '@/lib/useHomeParallax';
import { modeNavFadeClass, modeStageClass, useAuth } from '@/providers/AuthProvider';
import { useLocale } from '@/providers/LocaleProvider';

const OrganizerHomeView = dynamic(
  () =>
    import('@/components/organizer/OrganizerHomeView').then(
      (mod) => mod.OrganizerHomeView,
    ),
  { ssr: false },
);

export interface ClientHomeCache {
  categories: CategorySummary[];
  activities: ActivitySummary[];
  availableCities: string[];
  totalActivities: number;
}

const clientHomeCacheByLocale: Partial<Record<Locale, ClientHomeCache>> = {};

function ClientHomeView({ initialData }: { initialData?: ClientHomeCache | null }) {
  const auth = useAuth();
  const { locale } = useLocale();
  const stageRef = useRef<HTMLDivElement>(null);

  const seed =
    clientHomeCacheByLocale[locale] ??
    (locale === 'pl' ? initialData : null) ??
    initialData ??
    clientHomeCacheByLocale.pl ??
    null;

  const [categories, setCategories] = useState<CategorySummary[]>(
    () => seed?.categories ?? [],
  );
  const [activities, setActivities] = useState<ActivitySummary[]>(
    () => seed?.activities ?? [],
  );
  const [availableCities, setAvailableCities] = useState<string[]>(
    () => seed?.availableCities ?? [],
  );
  const [totalActivities, setTotalActivities] = useState<number>(
    () => seed?.totalActivities ?? 0,
  );
  const [loading, setLoading] = useState(() => !seed);

  useEffect(() => {
    if (initialData && !clientHomeCacheByLocale.pl) {
      clientHomeCacheByLocale.pl = initialData;
    }

    const cached = clientHomeCacheByLocale[locale];
    if (cached) {
      setCategories(cached.categories);
      setActivities(cached.activities);
      setAvailableCities(cached.availableCities);
      setTotalActivities(cached.totalActivities);
      setLoading(false);
      return;
    }

    const controller = new AbortController();

    Promise.all([
      getJson<CategorySummary[]>(`/api/v1/categories?locale=${locale}`, {
        signal: controller.signal,
      }),
      getJson<ActivityListResponse>(
        `/api/v1/activities?per_page=24&locale=${locale}`,
        {
          signal: controller.signal,
        },
      ),
    ])
      .then(([cats, list]) => {
        const nextCache: ClientHomeCache = {
          categories: cats,
          activities: list.items,
          availableCities: list.available_cities,
          totalActivities: list.total,
        };
        clientHomeCacheByLocale[locale] = nextCache;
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
  }, [initialData, locale]);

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
      <main className={`relative z-10 flex-1 min-h-[calc(100vh-4rem)] ${modeStageClass(auth.modeMotion, '/')}`}>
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
      <div className={`relative z-10 ${modeNavFadeClass(auth.modeMotion, '/')}`}>
        <Footer />
      </div>
    </div>
  );
}

export default function HomePageClient({
  initialData,
}: {
  initialData?: ClientHomeCache | null;
}) {
  const auth = useAuth();

  if (auth.loaded && auth.isLoggedIn && auth.isOrganizerMode && auth.hasOrganizerAccess) {
    return <OrganizerHomeView />;
  }

  return <ClientHomeView initialData={initialData} />;
}
