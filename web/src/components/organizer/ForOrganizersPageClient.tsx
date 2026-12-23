'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { Footer } from '@/components/Footer';
import { Navbar } from '@/components/Navbar';
import { Badge } from '@/components/design-system/Badge';
import { LinkButton, composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import {
  IconActivity,
  IconArrowRight,
  IconBriefcase,
  IconCalendar,
  IconCheckCircle,
  IconChevronDown,
  IconClock,
  IconLayers,
  IconMessage,
  IconShieldCheck,
  IconSparkles,
  IconSwitchHorizontal,
  IconUsers,
} from '@/components/design-system/icons';
import { Container, Section, SectionHeading } from '@/components/design-system/Layout';
import { errorMessage } from '@/lib/api';
import { modeNavFadeClass, modeStageClass, useAuth } from '@/providers/AuthProvider';

const HIGHLIGHTS = [
  { label: 'Koszt startu', value: '0 zł', sub: 'Darmowe konto i publikacja ofert' },
  { label: 'Harmonogram', value: 'Do 52 tyg.', sub: 'Generator cyklicznych terminów' },
  { label: 'Komunikacja', value: 'Czaty grup', sub: 'Automatyczne dla każdej grupy' },
  { label: 'Dwa tryby', value: 'Jedno konto', sub: 'Klient i Organizator razem' },
];

const STEPS = [
  {
    number: '01',
    title: 'Aktywuj profil organizatora',
    summary: 'Jedno kliknięcie na istniejącym koncie lub szybka rejestracja.',
    details: [
      'Nie musisz zakładać drugiego konta e-mail — tryb organizatora działa obok konta klienta.',
      'Uzupełniasz nazwę, krótki opis, miasto i stronę www — od razu powstaje Twoja publiczna wizytówka.',
      'W każdej chwili możesz przełączyć się między widokiem klienta i organizatora.',
    ],
  },
  {
    number: '02',
    title: 'Przygotuj ofertę zajęć',
    summary: 'Dodajesz opis, kategorię, wiek uczestników, cenę i galerię zdjęć.',
    details: [
      'Wybierasz formę prowadzenia: stacjonarnie, online lub hybrydowo.',
      'Ustalasz przejrzysty cennik — za pojedyncze zajęcia, tydzień, miesiąc, kurs lub warsztat.',
      'Możesz zapisać ofertę jako Prywatną (szkic), dopracować szczegóły i opublikować jednym kliknięciem.',
    ],
  },
  {
    number: '03',
    title: 'Podziel na grupy i dodaj terminy',
    summary: 'Tworzysz grupy z limitami miejsc i generujesz plan na cały semestr.',
    details: [
      'Każde zajęcia mogą mieć wiele grup (np. poziom podstawowy, zaawansowany, poranny).',
      'Dodajesz pojedyncze daty albo generujesz cykliczne spotkania na wybrane dni tygodnia.',
      'System pilnuje limitu miejsc w każdej grupie i nie pozwala na nadkomplet.',
    ],
  },
  {
    number: '04',
    title: 'Przyjmuj zapisy i bądź w kontakcie',
    summary: 'Masz listę uczestników, obecność, listę rezerwową i czaty w jednym panelu.',
    details: [
      'Uczestnicy zapisują siebie lub swoje dzieci, a przy braku miejsc dołączają do listy rezerwowej.',
      'W panelu Zapisy oznaczasz status obecności i masz szybki podgląd uwag od opiekunów.',
      'Każda grupa dostaje własny czat, a zainteresowani mogą napisać do Ciebie także w wiadomości prywatnej.',
    ],
  },
];

const FEATURES = [
  {
    icon: <IconLayers className="h-5 w-5" />,
    title: 'Elastyczny edytor ofert',
    body: 'Okładka, galeria do 10 zdjęć, kategoria wiekowa, lokalizacja oraz pełna kontrola nad widocznością (Publiczne / Prywatne).',
  },
  {
    icon: <IconCalendar className="h-5 w-5" />,
    title: 'Terminy pojedyncze i cykliczne',
    body: 'Utwórz do 52 przyszłych terminów naraz dla wybranej grupy i zmieniaj pojemność konkretnych spotkań, gdy tego potrzebujesz.',
  },
  {
    icon: <IconUsers className="h-5 w-5" />,
    title: 'Lista zapisów i obecności',
    body: 'Wszystkie rezerwacje uporządkowane według zajęć, grup i dat. Oznaczaj statusy: potwierdzone, obecny, nieobecny lub anulowane.',
  },
  {
    icon: <IconMessage className="h-5 w-5" />,
    title: 'Czaty ogólne, grupowe i prywatne',
    body: 'Bez rozrzuconych SMS-ów i grup na komunikatorach. Ogłoszenia trafiają od razu do zapisanych osób z danej grupy.',
  },
  {
    icon: <IconShieldCheck className="h-5 w-5" />,
    title: 'Publiczna wizytówka i opinie',
    body: 'Własna strona organizatora z listą wszystkich zajęć, ocenami od uczestników i możliwością uzyskania odznaki weryfikacji.',
  },
  {
    icon: <IconActivity className="h-5 w-5" />,
    title: 'Przejrzyste centrum startowe',
    body: 'Gdy pracujesz w trybie organizatora, Twoja strona główna pokazuje najważniejsze liczby, aktywne oferty i szybkie skróty.',
  },
];

const AUDIENCE_TAGS = [
  'Szkoły językowe i lektorzy',
  'Kluby sportowe i trenerzy',
  'Szkoły tańca i muzyki',
  'Pracownie plastyczne i rękodzieła',
  'Warsztaty kulinarne i weekendowe',
  'Programowanie, robotyka i korepetycje',
  'Zajęcia dla dzieci i rodzin',
  'Kursy online i hybrydowe',
];

const FAQ_ITEMS = [
  {
    question: 'Czy muszę zakładać osobne konto, jeśli mam już konto klienta?',
    answer:
      'Nie. W Kursingo jedno konto obsługuje oba tryby. Jeśli masz już konto klienta, wystarczy jedno kliknięcie „Aktywuj konto organizatora” — nic nie tracisz ze swoich rezerwacji, a w panelu konta możesz swobodnie przełączać się między widokiem klienta i organizatora.',
  },
  {
    question: 'Czy mogę najpierw przygotować ofertę bez publikowania jej w katalogu?',
    answer:
      'Tak. Nowe zajęcia możesz zapisać ze statusem „Prywatne”. Dopóki nie zmienisz statusu na „Publiczne”, oferta jest widoczna wyłącznie dla Ciebie w panelu organizatora — możesz spokojnie dodać zdjęcia, grupy i terminy.',
  },
  {
    question: 'Jak działają grupy, limity miejsc i lista rezerwowa?',
    answer:
      'W ramach jednych zajęć możesz utworzyć dowolną liczbę grup (np. wiekowych lub poziomów) z osobnym limitem miejsc. Gdy wszystkie miejsca w danym terminie zostaną zajęte, zapis blokuje się automatycznie, a kolejni chętni mogą zapisać się na listę rezerwową.',
  },
  {
    question: 'Jak wygląda kontakt z uczestnikami i rodzicami?',
    answer:
      'Każda grupa posiada dedykowany czat grupowy, do którego uczestnik trafia po zapisaniu się na zajęcia. Dodatkowo dostępne są czaty ogólne zajęć oraz wiadomości prywatne, dzięki czemu cała komunikacja zostaje w jednym miejscu.',
  },
  {
    question: 'Jak zmienić widok między stroną główną organizatora a stroną klienta?',
    answer:
      'W panelu konta (/konto) oraz w panelu studia (/organizer) znajdziesz przełącznik „Klient / Organizator”. Gdy jesteś w trybie organizatora, wejście na stronę główną wyświetla Twoje centrum organizatora; w trybie klienta widzisz standardowy katalog zajęć.',
  },
  {
    question: 'Czym jest odznaka zweryfikowanego organizatora?',
    answer:
      'Zweryfikowani organizatorzy otrzymują specjalną odznakę widoczną na kartach zajęć i na publicznej wizytówce. Pomaga ona rodzicom i uczestnikom szybciej zaufać ofercie. Weryfikację przyznaje zespół Kursingo po uzupełnieniu pełnego profilu.',
  },
];

export function ForOrganizersPageClient() {
  const auth = useAuth();
  const router = useRouter();
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [actionError, setActionError] = useState<string | null>(null);

  const handleActivateOrOpen = async (destination: '/organizer' | '/') => {
    setActionError(null);
    if (!auth.isLoggedIn) {
      router.push('/rejestracja?next=organizer');
      return;
    }

    try {
      await auth.switchMode('organizer', { navigateTo: destination });
    } catch (err) {
      setActionError(errorMessage(err));
    }
  };

  const renderPrimaryActions = (centered = false) => {
    const wrapClass = centered
      ? 'flex flex-wrap items-center justify-center gap-3'
      : 'flex flex-wrap items-center gap-3';

    if (!auth.loaded) {
      return (
        <div className={wrapClass}>
          <div className="h-12 w-52 animate-pulse rounded-[var(--radius-control)] bg-surface-subtle" />
        </div>
      );
    }

    if (!auth.isLoggedIn) {
      return (
        <div className={wrapClass}>
          <LinkButton href="/rejestracja?next=organizer" variant="primary" size="lg">
            Załóż konto i zacznij
            <IconArrowRight className="h-4 w-4" />
          </LinkButton>
          <LinkButton href="/logowanie?next=organizer" variant="secondary" size="lg">
            Mam już konto — zaloguj się
          </LinkButton>
        </div>
      );
    }

    if (auth.hasOrganizerAccess) {
      return (
        <div className={wrapClass}>
          <button
            type="button"
            disabled={auth.switchingMode}
            onClick={() => void handleActivateOrOpen('/organizer')}
            className={composeButtonClasses('primary', 'lg', false)}
          >
            <IconBriefcase className="h-4 w-4" />
            {auth.switchingMode ? 'Przełączanie...' : 'Otwórz studio organizatora'}
          </button>
          <button
            type="button"
            disabled={auth.switchingMode}
            onClick={() => void handleActivateOrOpen('/')}
            className={composeButtonClasses('secondary', 'lg', false)}
          >
            Przejdź na stronę główną organizatora
          </button>
        </div>
      );
    }

    return (
      <div className={wrapClass}>
        <button
          type="button"
          disabled={auth.switchingMode}
          onClick={() => void handleActivateOrOpen('/organizer')}
          className={composeButtonClasses('primary', 'lg', false)}
        >
          <IconSwitchHorizontal className="h-4 w-4" />
          {auth.switchingMode ? 'Aktywowanie...' : 'Aktywuj darmowe konto organizatora'}
        </button>
        <a href="#jak-to-dziala" className={composeButtonClasses('secondary', 'lg', false)}>
          Zobacz, jak to działa
        </a>
      </div>
    );
  };

  return (
    <div className="min-h-screen flex flex-col bg-canvas">
      <Navbar />
      <main className={`flex-1 min-h-[calc(100vh-4rem)] overflow-x-clip ${modeStageClass(auth.modeMotion, '/dla-organizatorow')}`}>
        {/* Hero */}
        <section className="relative overflow-hidden border-b border-line bg-surface">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[30rem] bg-[radial-gradient(ellipse_75%_55%_at_50%_0%,rgba(109,74,255,0.14),transparent_72%)] dark:bg-[radial-gradient(ellipse_75%_55%_at_50%_0%,rgba(120,88,255,0.24),transparent_72%)]"
          />

          <Container className="relative py-16 sm:py-20 lg:py-24">
            <div className="grid items-center gap-12 lg:grid-cols-[1.15fr_0.85fr]">
              <div>
                <Badge tone="brand">
                  <IconSparkles className="h-3.5 w-3.5" />
                  Dla organizatorów, szkół i instruktorów
                </Badge>

                <h1 className="mt-5 font-display text-[2.25rem] font-bold leading-[1.08] tracking-[-0.03em] text-ink sm:text-5xl">
                  Prowadź zajęcia.{' '}
                  <span className="text-brand-500">Zapisy i grupy</span> miej zawsze pod kontrolą.
                </h1>

                <p className="mt-5 max-w-2xl text-base leading-relaxed text-ink-secondary sm:text-lg">
                  Kursingo daje Ci jedno przejrzyste miejsce do publikowania ofert, układania
                  harmonogramu, zbierania zapisów i kontaktu z uczestnikami — bez arkuszy i
                  dziesiątek wiadomości rozsianych po komunikatorach.
                </p>

                {actionError ? (
                  <p role="alert" className="mt-4 text-sm font-medium text-danger-600">
                    {actionError}
                  </p>
                ) : null}

                <div className="mt-8">{renderPrimaryActions(false)}</div>

                <p className="mt-4 flex items-center gap-2 text-xs text-ink-muted">
                  <IconClock className="h-3.5 w-3.5 text-brand-500" />
                  Utworzenie pierwszej oferty i grup zajmuje mniej niż 3 minuty.
                </p>
              </div>

              {/* Studio Preview Mockup Card */}
              <Card
                padding="lg"
                className="bg-[#191827] text-white border-[#191827] dark:bg-[#19172c] dark:border-brand-400/25 shadow-popover"
              >
                <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-4">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-brand-300">
                      Podgląd przepływu pracy
                    </p>
                    <p className="mt-1 font-display text-lg font-bold">
                      Studio Organizatora
                    </p>
                  </div>
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-brand-500/25 text-brand-300">
                    <IconBriefcase className="h-5 w-5" />
                  </span>
                </div>

                <div className="mt-5 space-y-3">
                  {[
                    {
                      title: '1. Oferta w katalogu',
                      meta: 'Zdjęcia, opis, przedział wiekowy i cena',
                      badge: 'Publiczne',
                    },
                    {
                      title: '2. Grupy i cykliczne terminy',
                      meta: 'Wtorki i czwartki · limit 12 osób',
                      badge: '24 terminy',
                    },
                    {
                      title: '3. Lista zapisów i obecność',
                      meta: 'Potwierdzeni uczestnicy + kolejka rezerwowa',
                      badge: '10 / 12 miejsc',
                    },
                    {
                      title: '4. Czat grupy',
                      meta: 'Szybkie ogłoszenia dla całej grupy',
                      badge: 'Automatyczny',
                    },
                  ].map((item) => (
                    <div
                      key={item.title}
                      className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white">{item.title}</p>
                        <p className="mt-0.5 text-xs text-white/65">{item.meta}</p>
                      </div>
                      <span className="shrink-0 rounded-full bg-brand-500/25 px-2.5 py-1 text-[11px] font-semibold text-brand-200">
                        {item.badge}
                      </span>
                    </div>
                  ))}
                </div>
              </Card>
            </div>

            <dl className="mt-14 grid grid-cols-2 gap-6 border-t border-line pt-8 lg:grid-cols-4">
              {HIGHLIGHTS.map((item) => (
                <div key={item.label}>
                  <dt className="text-xs font-medium text-ink-muted">{item.label}</dt>
                  <dd className="mt-1 font-display text-2xl font-bold tracking-tight text-ink">
                    {item.value}
                  </dd>
                  <p className="mt-0.5 text-xs text-ink-secondary">{item.sub}</p>
                </div>
              ))}
            </dl>
          </Container>
        </section>

        {/* Step by step */}
        <Section id="jak-to-dziala" surface="canvas">
          <SectionHeading
            eyebrow="Jak to działa krok po kroku"
            title="Od uruchomienia profilu do pełnej grupy w 4 krokach"
            subtitle="Zaprojektowaliśmy cały proces tak, abyś mógł wystartować w kilka minut i mieć pełny obraz tego, jak działają zapisy."
          />

          <div className="mt-10 grid gap-6 md:grid-cols-2">
            {STEPS.map((step) => (
              <Card key={step.number} padding="lg" className="h-full">
                <div className="flex items-center justify-between gap-3">
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-brand-100 font-display text-sm font-bold text-brand-700 tabular-nums">
                    {step.number}
                  </span>
                  <span className="text-xs font-medium text-ink-muted">
                    Krok {Number(step.number)} z {STEPS.length}
                  </span>
                </div>

                <h3 className="mt-4 font-display text-xl font-semibold text-ink">
                  {step.title}
                </h3>
                <p className="mt-1.5 text-sm font-medium text-ink-secondary">
                  {step.summary}
                </p>

                <ul className="mt-4 space-y-2.5 border-t border-line pt-4">
                  {step.details.map((detail) => (
                    <li
                      key={detail}
                      className="flex items-start gap-2.5 text-sm leading-relaxed text-ink-secondary"
                    >
                      <span className="mt-0.5 text-brand-500">
                        <IconCheckCircle className="h-4 w-4" />
                      </span>
                      <span>{detail}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            ))}
          </div>
        </Section>

        {/* Features */}
        <Section id="narzedzia" surface="white" className="border-y border-line">
          <SectionHeading
            eyebrow="Narzędzia organizatora"
            title="Wszystko, czego potrzebujesz do prowadzenia zajęć"
            subtitle="Bez instalowania dodatkowych aplikacji — zarządzasz ofertą, terminami i uczestnikami z przeglądarki na komputerze lub telefonie."
          />

          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feature) => (
              <Card key={feature.title} padding="md" className="h-full">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-[var(--radius-control)] bg-brand-100 text-brand-600">
                  {feature.icon}
                </span>
                <h3 className="mt-4 font-display text-base font-semibold text-ink">
                  {feature.title}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-secondary">
                  {feature.body}
                </p>
              </Card>
            ))}
          </div>
        </Section>

        {/* Who is it for */}
        <Section surface="tint">
          <div className="mx-auto max-w-4xl text-center">
            <SectionHeading
              eyebrow="Dla kogo"
              title="Sprawdza się u solowych instruktorów i większych szkół"
              subtitle="Niezależnie od tego, czy prowadzisz jedną grupę raz w tygodniu, czy kilkadziesiąt terminów w różnych lokalizacjach."
              align="center"
            />
            <div className="mt-8 flex flex-wrap items-center justify-center gap-2.5">
              {AUDIENCE_TAGS.map((tag) => (
                <span
                  key={tag}
                  className="rounded-full border border-brand-200 bg-surface px-4 py-2 text-sm font-medium text-ink shadow-xs"
                >
                  {tag}
                </span>
              ))}
            </div>
          </div>
        </Section>

        {/* FAQ */}
        <Section id="faq" surface="white" className="border-t border-line">
          <div className="mx-auto max-w-3xl">
            <SectionHeading
              eyebrow="Pytania i odpowiedzi"
              title="Najczęstsze pytania przed startem"
              subtitle="Krótkie konkrety o tym, jak działa konto organizatora na Kursingo."
              align="center"
            />

            <div className="mt-10 divide-y divide-line rounded-[var(--radius-card)] border border-line bg-surface">
              {FAQ_ITEMS.map((item, index) => {
                const isOpen = openFaq === index;
                return (
                  <div key={item.question}>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaq(isOpen ? null : index)}
                      className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-surface-subtle/60 cursor-pointer focus-ring"
                    >
                      <span className="font-display text-sm font-semibold text-ink sm:text-base">
                        {item.question}
                      </span>
                      <IconChevronDown
                        className={`h-4 w-4 shrink-0 text-ink-muted transition-transform duration-150 ${
                          isOpen ? 'rotate-180 text-brand-600' : ''
                        }`}
                      />
                    </button>
                    {isOpen ? (
                      <div className="px-5 pb-5 text-sm leading-relaxed text-ink-secondary">
                        {item.answer}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        </Section>

        {/* Final CTA */}
        <Section surface="canvas">
          <div className="relative overflow-hidden rounded-[var(--radius-panel)] border border-brand-200 bg-brand-100/90 px-6 py-12 text-center sm:px-12 sm:py-16">
            <div className="mx-auto max-w-2xl">
              <h2 className="font-display text-2xl font-bold tracking-[-0.02em] text-ink sm:text-3xl">
                Gotowy, żeby uruchomić swoje zajęcia na Kursingo?
              </h2>
              <p className="mt-3 text-base leading-relaxed text-ink-secondary">
                Aktywuj bezpłatny profil organizatora i dodaj swoją pierwszą ofertę — na start
                możesz zapisać ją jako szkic i opublikować, gdy będzie gotowa.
              </p>
              <div className="mt-8">{renderPrimaryActions(true)}</div>
              <p className="mt-5 text-xs text-ink-muted">
                Szukasz zajęć dla siebie lub dziecka?{' '}
                <Link href="/" className="font-semibold text-brand-600 hover:text-brand-700">
                  Wróć na stronę główną klienta
                </Link>
              </p>
            </div>
          </div>
        </Section>
      </main>
      <div className={modeNavFadeClass(auth.modeMotion, '/dla-organizatorow')}>
        <Footer />
      </div>
    </div>
  );
}
