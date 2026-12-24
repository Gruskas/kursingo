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
import { useLocale } from '@/providers/LocaleProvider';

export function ForOrganizersPageClient() {
  const auth = useAuth();
  const { tr } = useLocale();
  const router = useRouter();
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [actionError, setActionError] = useState<string | null>(null);

  const highlights = [
    {
      label: tr('Koszt startu', 'Startup cost'),
      value: tr('0 zł', '0 PLN'),
      sub: tr('Darmowe konto i publikacja ofert', 'Free account and listing publication'),
    },
    {
      label: tr('Harmonogram', 'Schedule'),
      value: tr('Do 52 tyg.', 'Up to 52 wks'),
      sub: tr('Generator cyklicznych terminów', 'Recurring session generator'),
    },
    {
      label: tr('Komunikacja', 'Communication'),
      value: tr('Czaty grup', 'Group chats'),
      sub: tr('Automatyczne dla każdej grupy', 'Automatic for every group'),
    },
    {
      label: tr('Dwa tryby', 'Two modes'),
      value: tr('Jedno konto', 'One account'),
      sub: tr('Klient i Organizator razem', 'Customer and Organizer together'),
    },
  ];

  const steps = [
    {
      number: '01',
      title: tr('Aktywuj profil organizatora', 'Activate your organizer profile'),
      summary: tr(
        'Jedno kliknięcie na istniejącym koncie lub szybka rejestracja.',
        'One click on an existing account or a quick sign-up.',
      ),
      details: [
        tr(
          'Nie musisz zakładać drugiego konta e-mail — tryb organizatora działa obok konta klienta.',
          'You do not need a second email account — organizer mode works alongside your customer account.',
        ),
        tr(
          'Uzupełniasz nazwę, krótki opis, miasto i stronę www — od razu powstaje Twoja publiczna wizytówka.',
          'Fill in your name, short bio, city, and website — your public profile page is created right away.',
        ),
        tr(
          'W każdej chwili możesz przełączyć się między widokiem klienta i organizatora.',
          'Switch between customer and organizer views at any time.',
        ),
      ],
    },
    {
      number: '02',
      title: tr('Przygotuj ofertę zajęć', 'Create your activity listing'),
      summary: tr(
        'Dodajesz opis, kategorię, wiek uczestników, cenę i galerię zdjęć.',
        'Add a description, category, participant age, price, and photo gallery.',
      ),
      details: [
        tr(
          'Wybierasz formę prowadzenia: stacjonarnie, online lub hybrydowo.',
          'Choose the delivery format: in-person, online, or hybrid.',
        ),
        tr(
          'Ustalasz przejrzysty cennik — za pojedyncze zajęcia, tydzień, miesiąc, kurs lub warsztat.',
          'Set clear pricing — per session, week, month, course, or workshop.',
        ),
        tr(
          'Możesz zapisać ofertę jako Prywatną (szkic), dopracować szczegóły i opublikować jednym kliknięciem.',
          'Save a listing as Private (draft), polish the details, and publish with one click.',
        ),
      ],
    },
    {
      number: '03',
      title: tr('Podziel na grupy i dodaj terminy', 'Organize groups and add sessions'),
      summary: tr(
        'Tworzysz grupy z limitami miejsc i generujesz plan na cały semestr.',
        'Create groups with seat limits and generate a schedule for the whole term.',
      ),
      details: [
        tr(
          'Każde zajęcia mogą mieć wiele grup (np. poziom podstawowy, zaawansowany, poranny).',
          'Each activity can have multiple groups (e.g. beginner, advanced, morning).',
        ),
        tr(
          'Dodajesz pojedyncze daty albo generujesz cykliczne spotkania na wybrane dni tygodnia.',
          'Add single dates or generate recurring sessions on selected days of the week.',
        ),
        tr(
          'System pilnuje limitu miejsc w każdej grupie i nie pozwala na nadkomplet.',
          'The system enforces capacity limits in every group and prevents overbooking.',
        ),
      ],
    },
    {
      number: '04',
      title: tr('Przyjmuj zapisy i bądź w kontakcie', 'Take bookings and stay in touch'),
      summary: tr(
        'Masz listę uczestników, obecność, listę rezerwową i czaty w jednym panelu.',
        'Manage participant rosters, attendance, waitlists, and chats in one studio.',
      ),
      details: [
        tr(
          'Uczestnicy zapisują siebie lub swoje dzieci, a przy braku miejsc dołączają do listy rezerwowej.',
          'Participants enroll themselves or their children, and join the waitlist when a session is full.',
        ),
        tr(
          'W panelu Zapisy oznaczasz status obecności i masz szybki podgląd uwag od opiekunów.',
          'Mark attendance in the Bookings panel and quickly review notes from guardians.',
        ),
        tr(
          'Każda grupa dostaje własny czat, a zainteresowani mogą napisać do Ciebie także w wiadomości prywatnej.',
          'Every group gets its own chat, and prospective participants can also send you direct messages.',
        ),
      ],
    },
  ];

  const features = [
    {
      icon: <IconLayers className="h-5 w-5" />,
      title: tr('Elastyczny edytor ofert', 'Flexible listing editor'),
      body: tr(
        'Okładka, galeria do 10 zdjęć, kategoria wiekowa, lokalizacja oraz pełna kontrola nad widocznością (Publiczne / Prywatne).',
        'Cover photo, gallery of up to 10 images, age range, location, and full visibility control (Public / Private).',
      ),
    },
    {
      icon: <IconCalendar className="h-5 w-5" />,
      title: tr('Terminy pojedyncze i cykliczne', 'Single and recurring sessions'),
      body: tr(
        'Utwórz do 52 przyszłych terminów naraz dla wybranej grupy i zmieniaj pojemność konkretnych spotkań, gdy tego potrzebujesz.',
        'Generate up to 52 upcoming sessions at once for any group and override capacity on individual dates whenever needed.',
      ),
    },
    {
      icon: <IconUsers className="h-5 w-5" />,
      title: tr('Lista zapisów i obecności', 'Bookings and attendance roster'),
      body: tr(
        'Wszystkie rezerwacje uporządkowane według zajęć, grup i dat. Oznaczaj statusy: potwierdzone, obecny, nieobecny lub anulowane.',
        'All bookings organized by activity, group, and date. Track statuses: confirmed, attended, no-show, or cancelled.',
      ),
    },
    {
      icon: <IconMessage className="h-5 w-5" />,
      title: tr('Czaty ogólne, grupowe i prywatne', 'General, group, and direct chats'),
      body: tr(
        'Bez rozrzuconych SMS-ów i grup na komunikatorach. Ogłoszenia trafiają od razu do zapisanych osób z danej grupy.',
        'No more scattered texts and external chat groups. Announcements reach everyone enrolled in the group right away.',
      ),
    },
    {
      icon: <IconShieldCheck className="h-5 w-5" />,
      title: tr('Publiczna wizytówka i opinie', 'Public profile and reviews'),
      body: tr(
        'Własna strona organizatora z listą wszystkich zajęć, ocenami od uczestników i możliwością uzyskania odznaki weryfikacji.',
        'Your own organizer page featuring all your activities, participant ratings, and eligibility for a verified badge.',
      ),
    },
    {
      icon: <IconActivity className="h-5 w-5" />,
      title: tr('Przejrzyste centrum startowe', 'Clear starting hub'),
      body: tr(
        'Gdy pracujesz w trybie organizatora, Twoja strona główna pokazuje najważniejsze liczby, aktywne oferty i szybkie skróty.',
        'While in organizer mode, your home page highlights key metrics, active listings, and quick shortcuts.',
      ),
    },
  ];

  const audienceTags = [
    tr('Szkoły językowe i lektorzy', 'Language schools & tutors'),
    tr('Kluby sportowe i trenerzy', 'Sports clubs & coaches'),
    tr('Szkoły tańca i muzyki', 'Dance & music schools'),
    tr('Pracownie plastyczne i rękodzieła', 'Art & craft studios'),
    tr('Warsztaty kulinarne i weekendowe', 'Culinary & weekend workshops'),
    tr('Programowanie, robotyka i korepetycje', 'Coding, robotics & tutoring'),
    tr('Zajęcia dla dzieci i rodzin', 'Kids & family activities'),
    tr('Kursy online i hybrydowe', 'Online & hybrid courses'),
  ];

  const faqItems = [
    {
      question: tr(
        'Czy muszę zakładać osobne konto, jeśli mam już konto klienta?',
        'Do I need a separate account if I already have a customer account?',
      ),
      answer: tr(
        'Nie. W Kursingo jedno konto obsługuje oba tryby. Jeśli masz już konto klienta, wystarczy jedno kliknięcie „Aktywuj konto organizatora” — nic nie tracisz ze swoich rezerwacji, a w panelu konta możesz swobodnie przełączać się między widokiem klienta i organizatora.',
        'No. On Kursingo, a single account supports both modes. If you already have a customer account, just click "Activate organizer account" — you keep all your bookings and can freely switch between customer and organizer views in your account panel.',
      ),
    },
    {
      question: tr(
        'Czy mogę najpierw przygotować ofertę bez publikowania jej w katalogu?',
        'Can I prepare a listing before publishing it to the catalog?',
      ),
      answer: tr(
        'Tak. Nowe zajęcia możesz zapisać ze statusem „Prywatne”. Dopóki nie zmienisz statusu na „Publiczne”, oferta jest widoczna wyłącznie dla Ciebie w panelu organizatora — możesz spokojnie dodać zdjęcia, grupy i terminy.',
        'Yes. You can save new activities as "Private". Until you change the status to "Public", the listing is visible only to you in the organizer studio — giving you time to add photos, groups, and sessions.',
      ),
    },
    {
      question: tr(
        'Jak działają grupy, limity miejsc i lista rezerwowa?',
        'How do groups, seat limits, and waitlists work?',
      ),
      answer: tr(
        'W ramach jednych zajęć możesz utworzyć dowolną liczbę grup (np. wiekowych lub poziomów) z osobnym limitem miejsc. Gdy wszystkie miejsca w danym terminie zostaną zajęte, zapis blokuje się automatycznie, a kolejni chętni mogą zapisać się na listę rezerwową.',
        'Within a single activity you can create any number of groups (e.g. by age or skill level) with separate seat limits. Once a session is full, booking closes automatically and additional participants can join the waitlist.',
      ),
    },
    {
      question: tr(
        'Jak wygląda kontakt z uczestnikami i rodzicami?',
        'How does communication with participants and parents work?',
      ),
      answer: tr(
        'Każda grupa posiada dedykowany czat grupowy, do którego uczestnik trafia po zapisaniu się na zajęcia. Dodatkowo dostępne są czaty ogólne zajęć oraz wiadomości prywatne, dzięki czemu cała komunikacja zostaje w jednym miejscu.',
        'Each group has a dedicated group chat that participants join automatically upon booking. Activity-wide general chats and direct messages are also available, keeping all communication in one place.',
      ),
    },
    {
      question: tr(
        'Jak zmienić widok między stroną główną organizatora a stroną klienta?',
        'How do I switch between the organizer home page and customer home page?',
      ),
      answer: tr(
        'W panelu konta (/konto) oraz w panelu studia (/organizer) znajdziesz przełącznik „Klient / Organizator”. Gdy jesteś w trybie organizatora, wejście na stronę główną wyświetla Twoje centrum organizatora; w trybie klienta widzisz standardowy katalog zajęć.',
        'In your account panel (/konto) and organizer studio (/organizer) you will find the "Customer / Organizer" mode switcher. In organizer mode, the home page displays your organizer hub; in customer mode, you see the standard activity catalog.',
      ),
    },
    {
      question: tr(
        'Czym jest odznaka zweryfikowanego organizatora?',
        'What is the verified organizer badge?',
      ),
      answer: tr(
        'Zweryfikowani organizatorzy otrzymują specjalną odznakę widoczną na kartach zajęć i na publicznej wizytówce. Pomaga ona rodzicom i uczestnikom szybciej zaufać ofercie. Weryfikację przyznaje zespół Kursingo po uzupełnieniu pełnego profilu.',
        'Verified organizers receive a badge displayed on activity cards and their public profile page, helping parents and participants trust listings faster. Verification is granted by the Kursingo team after your profile is complete.',
      ),
    },
  ];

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
            {tr('Załóż konto i zacznij', 'Create an account & get started')}
            <IconArrowRight className="h-4 w-4" />
          </LinkButton>
          <LinkButton href="/logowanie?next=organizer" variant="secondary" size="lg">
            {tr('Mam już konto — zaloguj się', 'I already have an account — log in')}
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
            {auth.switchingMode
              ? tr('Przełączanie...', 'Switching...')
              : tr('Otwórz studio organizatora', 'Open organizer studio')}
          </button>
          <button
            type="button"
            disabled={auth.switchingMode}
            onClick={() => void handleActivateOrOpen('/')}
            className={composeButtonClasses('secondary', 'lg', false)}
          >
            {tr('Przejdź na stronę główną organizatora', 'Go to organizer home')}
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
          {auth.switchingMode
            ? tr('Aktywowanie...', 'Activating...')
            : tr('Aktywuj darmowe konto organizatora', 'Activate free organizer account')}
        </button>
        <a href="#jak-to-dziala" className={composeButtonClasses('secondary', 'lg', false)}>
          {tr('Zobacz, jak to działa', 'See how it works')}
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
                  {tr(
                    'Dla organizatorów, szkół i instruktorów',
                    'For organizers, schools & instructors',
                  )}
                </Badge>

                <h1 className="mt-5 font-display text-[2.25rem] font-bold leading-[1.08] tracking-[-0.03em] text-ink sm:text-5xl">
                  {tr('Prowadź zajęcia.', 'Run your classes.')}{' '}
                  <span className="text-brand-500">
                    {tr('Zapisy i grupy', 'Bookings & groups')}
                  </span>{' '}
                  {tr('miej zawsze pod kontrolą.', 'always under control.')}
                </h1>

                <p className="mt-5 max-w-2xl text-base leading-relaxed text-ink-secondary sm:text-lg">
                  {tr(
                    'Kursingo daje Ci jedno przejrzyste miejsce do publikowania ofert, układania harmonogramu, zbierania zapisów i kontaktu z uczestnikami — bez arkuszy i dziesiątek wiadomości rozsianych po komunikatorach.',
                    'Kursingo gives you one clear place to publish listings, build schedules, collect bookings, and message participants — without spreadsheets or dozens of scattered chats.',
                  )}
                </p>

                {actionError ? (
                  <p role="alert" className="mt-4 text-sm font-medium text-danger-600">
                    {actionError}
                  </p>
                ) : null}

                <div className="mt-8">{renderPrimaryActions(false)}</div>

                <p className="mt-4 flex items-center gap-2 text-xs text-ink-muted">
                  <IconClock className="h-3.5 w-3.5 text-brand-500" />
                  {tr(
                    'Utworzenie pierwszej oferty i grup zajmuje mniej niż 3 minuty.',
                    'Creating your first listing and groups takes less than 3 minutes.',
                  )}
                </p>
              </div>

              {/* Studio Preview Mockup Card */}
              <Card
                padding="lg"
                className="border-brand-200/80 bg-gradient-to-br from-brand-50 via-surface to-surface text-ink shadow-popover dark:border-brand-400/25 dark:from-brand-100/60 dark:via-surface dark:to-surface"
              >
                <div className="flex items-center justify-between gap-4 border-b border-line pb-4">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-brand-600">
                      {tr('Podgląd przepływu pracy', 'Workflow preview')}
                    </p>
                    <p className="mt-1 font-display text-lg font-bold text-ink">
                      {tr('Studio Organizatora', 'Organizer Studio')}
                    </p>
                  </div>
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-brand-100 text-brand-600 dark:bg-brand-500/20 dark:text-brand-400">
                    <IconBriefcase className="h-5 w-5" />
                  </span>
                </div>

                <div className="mt-5 space-y-3">
                  {[
                    {
                      title: tr('1. Oferta w katalogu', '1. Listing in the catalog'),
                      meta: tr(
                        'Zdjęcia, opis, przedział wiekowy i cena',
                        'Photos, description, age range, and price',
                      ),
                      badge: tr('Publiczne', 'Public'),
                    },
                    {
                      title: tr('2. Grupy i cykliczne terminy', '2. Groups & recurring sessions'),
                      meta: tr(
                        'Wtorki i czwartki · limit 12 osób',
                        'Tuesdays & Thursdays · limit 12 seats',
                      ),
                      badge: tr('24 terminy', '24 sessions'),
                    },
                    {
                      title: tr('3. Lista zapisów i obecność', '3. Bookings roster & attendance'),
                      meta: tr(
                        'Potwierdzeni uczestnicy + kolejka rezerwowa',
                        'Confirmed participants + waitlist',
                      ),
                      badge: tr('10 / 12 miejsc', '10 / 12 seats'),
                    },
                    {
                      title: tr('4. Czat grupy', '4. Group chat'),
                      meta: tr(
                        'Szybkie ogłoszenia dla całej grupy',
                        'Quick updates for the entire group',
                      ),
                      badge: tr('Automatyczny', 'Automatic'),
                    },
                  ].map((item) => (
                    <div
                      key={item.title}
                      className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface/90 px-3.5 py-3 shadow-xs dark:bg-surface-subtle/60"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-ink">{item.title}</p>
                        <p className="mt-0.5 text-xs text-ink-secondary">{item.meta}</p>
                      </div>
                      <span className="shrink-0 rounded-full border border-brand-200/70 bg-brand-100 px-2.5 py-1 text-[11px] font-semibold text-brand-700 dark:border-brand-400/25 dark:bg-brand-500/20 dark:text-brand-800">
                        {item.badge}
                      </span>
                    </div>
                  ))}
                </div>
              </Card>
            </div>

            <dl className="mt-14 grid grid-cols-2 gap-6 border-t border-line pt-8 lg:grid-cols-4">
              {highlights.map((item) => (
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
            eyebrow={tr('Jak to działa krok po kroku', 'How it works step by step')}
            title={tr(
              'Od uruchomienia profilu do pełnej grupy w 4 krokach',
              'From profile setup to a full group in 4 steps',
            )}
            subtitle={tr(
              'Zaprojektowaliśmy cały proces tak, abyś mógł wystartować w kilka minut i mieć pełny obraz tego, jak działają zapisy.',
              'We designed the entire workflow so you can launch in minutes and stay on top of every booking.',
            )}
          />

          <div className="mt-10 grid gap-6 md:grid-cols-2">
            {steps.map((step) => (
              <Card key={step.number} padding="lg" className="h-full">
                <div className="flex items-center justify-between gap-3">
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-brand-100 font-display text-sm font-bold text-brand-700 tabular-nums">
                    {step.number}
                  </span>
                  <span className="text-xs font-medium text-ink-muted">
                    {tr(
                      `Krok ${Number(step.number)} z ${steps.length}`,
                      `Step ${Number(step.number)} of ${steps.length}`,
                    )}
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
            eyebrow={tr('Narzędzia organizatora', 'Organizer tools')}
            title={tr(
              'Wszystko, czego potrzebujesz do prowadzenia zajęć',
              'Everything you need to run your classes',
            )}
            subtitle={tr(
              'Bez instalowania dodatkowych aplikacji — zarządzasz ofertą, terminami i uczestnikami z przeglądarki na komputerze lub telefonie.',
              'No extra apps to install — manage listings, schedules, and participants right from your desktop or mobile browser.',
            )}
          />

          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((feature) => (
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
              eyebrow={tr('Dla kogo', 'Who it is for')}
              title={tr(
                'Sprawdza się u solowych instruktorów i większych szkół',
                'Built for solo instructors and larger schools alike',
              )}
              subtitle={tr(
                'Niezależnie od tego, czy prowadzisz jedną grupę raz w tygodniu, czy kilkadziesiąt terminów w różnych lokalizacjach.',
                'Whether you teach one weekly group or dozens of sessions across multiple venues.',
              )}
              align="center"
            />
            <div className="mt-8 flex flex-wrap items-center justify-center gap-2.5">
              {audienceTags.map((tag) => (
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
              eyebrow={tr('Pytania i odpowiedzi', 'Questions & answers')}
              title={tr(
                'Najczęstsze pytania przed startem',
                'Frequently asked questions',
              )}
              subtitle={tr(
                'Krótkie konkrety o tym, jak działa konto organizatora na Kursingo.',
                'Quick answers about how an organizer account works on Kursingo.',
              )}
              align="center"
            />

            <div className="mt-10 divide-y divide-line rounded-[var(--radius-card)] border border-line bg-surface">
              {faqItems.map((item, index) => {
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
                {tr(
                  'Gotowy, żeby uruchomić swoje zajęcia na Kursingo?',
                  'Ready to launch your classes on Kursingo?',
                )}
              </h2>
              <p className="mt-3 text-base leading-relaxed text-ink-secondary">
                {tr(
                  'Aktywuj bezpłatny profil organizatora i dodaj swoją pierwszą ofertę — na start możesz zapisać ją jako szkic i opublikować, gdy będzie gotowa.',
                  'Activate a free organizer profile and add your first listing — save it as a private draft at first and publish whenever you are ready.',
                )}
              </p>
              <div className="mt-8">{renderPrimaryActions(true)}</div>
              <p className="mt-5 text-xs text-ink-muted">
                {tr(
                  'Szukasz zajęć dla siebie lub dziecka?',
                  'Looking for classes for yourself or your child?',
                )}{' '}
                <Link href="/" className="font-semibold text-brand-600 hover:text-brand-700">
                  {tr('Wróć na stronę główną klienta', 'Back to customer home')}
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
