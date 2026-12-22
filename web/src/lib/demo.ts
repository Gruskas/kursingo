/** Static demo catalog for the public landing page preview. */

export type CategoryIcon =
  | 'sport'
  | 'languages'
  | 'music'
  | 'dance'
  | 'art'
  | 'coding'
  | 'cooking'
  | 'kids';

export interface CategoryItem {
  slug: string;
  label: string;
  subtitle: string;
  listingCount: string;
  icon: CategoryIcon;
}

export type AvailabilityTone = 'available' | 'few_left';

export interface ActivityCardData {
  id: string;
  title: string;
  organizer: string;
  categorySlug: string;
  categoryLabel: string;
  city: string;
  districtOrMode: string;
  ageRange: string;
  schedule: string;
  priceGrosze: number;
  priceUnit: string;
  rating: string;
  reviewCount: number;
  availability: AvailabilityTone;
  imageSrc: string;
  imageAlt: string;
}

/** Formats an integer minor-unit PLN amount into Polish display notation. */
export function formattedPrice(priceGrosze: number): string {
  const zloty = Math.trunc(priceGrosze / 100);
  const grosze = Math.abs(priceGrosze % 100);
  return grosze === 0
    ? `${zloty} zł`
    : `${zloty},${String(grosze).padStart(2, '0')} zł`;
}

export const DEMO_CITIES = [
  'Wszystkie',
  'Warszawa',
  'Kraków',
  'Wrocław',
  'Gdańsk',
  'Online',
];

export const DEMO_CATEGORIES: CategoryItem[] = [
  {
    slug: 'sport',
    label: 'Sport i ruch',
    subtitle: 'Tenis, pływanie, wspinaczka, joga',
    listingCount: '420+',
    icon: 'sport',
  },
  {
    slug: 'languages',
    label: 'Języki obce',
    subtitle: 'Konwersacje, egzaminy, zajęcia 1:1',
    listingCount: '310+',
    icon: 'languages',
  },
  {
    slug: 'music',
    label: 'Muzyka',
    subtitle: 'Pianino, gitara, wokal, produkcja',
    listingCount: '185+',
    icon: 'music',
  },
  {
    slug: 'dance',
    label: 'Taniec',
    subtitle: 'Współczesny, salsa, hip-hop, balet',
    listingCount: '160+',
    icon: 'dance',
  },
  {
    slug: 'art',
    label: 'Sztuka i rękodzieło',
    subtitle: 'Ceramika, rysunek, malarstwo, foto',
    listingCount: '215+',
    icon: 'art',
  },
  {
    slug: 'coding',
    label: 'Technologia i nauka',
    subtitle: 'Programowanie, robotyka, korepetycje',
    listingCount: '290+',
    icon: 'coding',
  },
  {
    slug: 'cooking',
    label: 'Warsztaty kulinarne',
    subtitle: 'Kuchnia świata, piekarstwo, kawa',
    listingCount: '95+',
    icon: 'cooking',
  },
  {
    slug: 'kids',
    label: 'Dla dzieci i młodzieży',
    subtitle: 'Kreatywne grupy, ruch, rozwój',
    listingCount: '380+',
    icon: 'kids',
  },
];

export const FEATURED_ACTIVITIES: ActivityCardData[] = [
  {
    id: 'tenis-mokotow',
    title: 'Tenis ziemny dla początkujących',
    organizer: 'Akademia Ruchu Kort',
    categorySlug: 'sport',
    categoryLabel: 'Sport i ruch',
    city: 'Warszawa',
    districtOrMode: 'Mokotów',
    ageRange: 'Dorośli 18+',
    schedule: 'Wt, Czw · 18:30',
    priceGrosze: 9500,
    priceUnit: '/ zajęcia',
    rating: '4,9',
    reviewCount: 142,
    availability: 'available',
    imageSrc: '/images/activity-tennis.jpg',
    imageAlt: 'Zajęcia tenisa ziemnego na słonecznym korcie',
  },
  {
    id: 'ceramika-kazimierz',
    title: 'Warsztaty toczenia na kole garncarskim',
    organizer: 'Pracownia Glina & Forma',
    categorySlug: 'art',
    categoryLabel: 'Sztuka i rękodzieło',
    city: 'Kraków',
    districtOrMode: 'Kazimierz',
    ageRange: '16+',
    schedule: 'Sob · 11:00',
    priceGrosze: 18000,
    priceUnit: '/ warsztat',
    rating: '5,0',
    reviewCount: 89,
    availability: 'few_left',
    imageSrc: '/images/activity-ceramics.jpg',
    imageAlt: 'Ręce formujące ceramiczną misę na kole garncarskim',
  },
  {
    id: 'pianino-indywidualne',
    title: 'Lekcje gry na pianinie (indywidualne)',
    organizer: 'Studio Brzmienie',
    categorySlug: 'music',
    categoryLabel: 'Muzyka',
    city: 'Wrocław',
    districtOrMode: 'Krzyki',
    ageRange: '6–15 lat',
    schedule: 'Elastyczny grafik',
    priceGrosze: 12000,
    priceUnit: '/ 50 min',
    rating: '4,9',
    reviewCount: 64,
    availability: 'available',
    imageSrc: '/images/activity-piano.jpg',
    imageAlt: 'Nauczyciel muzyki prowadzący lekcję gry na pianinie',
  },
];

export const RECOMMENDED_ACTIVITIES: ActivityCardData[] = [
  {
    id: 'angielski-konwersacje',
    title: 'Konwersacje z języka angielskiego (B2–C1)',
    organizer: 'Szkoła Most Językowy',
    categorySlug: 'languages',
    categoryLabel: 'Języki obce',
    city: 'Online',
    districtOrMode: 'Na żywo · max 6 osób',
    ageRange: 'Dorośli',
    schedule: 'Pon, Śr · 19:00',
    priceGrosze: 7500,
    priceUnit: '/ spotkanie',
    rating: '4,8',
    reviewCount: 214,
    availability: 'available',
    imageSrc: '/images/activity-english.jpg',
    imageAlt: 'Mała grupa dorosłych podczas konwersacji po angielsku',
  },
  {
    id: 'taniec-wspolczesny',
    title: 'Taniec współczesny — grupa otwarta',
    organizer: 'Przestrzeń Ruchu',
    categorySlug: 'dance',
    categoryLabel: 'Taniec',
    city: 'Gdańsk',
    districtOrMode: 'Wrzeszcz',
    ageRange: '16+',
    schedule: 'Śr · 18:00',
    priceGrosze: 6500,
    priceUnit: '/ zajęcia',
    rating: '4,9',
    reviewCount: 97,
    availability: 'few_left',
    imageSrc: '/images/activity-dance.jpg',
    imageAlt: 'Kameralna grupa podczas zajęć tańca współczesnego',
  },
  {
    id: 'robotyka-python',
    title: 'Robotyka i podstawy Pythona',
    organizer: 'Lab Młodych Twórców',
    categorySlug: 'coding',
    categoryLabel: 'Technologia i nauka',
    city: 'Warszawa',
    districtOrMode: 'Śródmieście',
    ageRange: '10–14 lat',
    schedule: 'Pt · 16:30',
    priceGrosze: 11000,
    priceUnit: '/ zajęcia',
    rating: '5,0',
    reviewCount: 76,
    availability: 'available',
    imageSrc: '/images/activity-coding.jpg',
    imageAlt: 'Nastolatek uczący się robotyki i programowania przy laptopie',
  },
];

export function allDemoActivities(): ActivityCardData[] {
  return [...FEATURED_ACTIVITIES, ...RECOMMENDED_ACTIVITIES];
}
