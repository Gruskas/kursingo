import type { Metadata } from 'next';

import {
  LegalDocumentLayout,
  type LegalSection,
} from '@/components/LegalDocumentLayout';

export const metadata: Metadata = {
  title: 'Polityka prywatności i RODO | Kursingo',
  description:
    'Informacje o przetwarzaniu danych osobowych, profili uczestników, ciasteczkach sesyjnych i prawach RODO w Kursingo.',
};

const SECTIONS: LegalSection[] = [
  {
    id: 'administrator-i-zakres',
    headingPl: 'Zakres przetwarzanych danych',
    headingEn: 'Scope of processed personal data',
    paragraphsPl: [
      'Przetwarzamy wyłącznie dane niezbędne do założenia konta, realizacji rezerwacji, obsługi płatności i faktur oraz bezpiecznej komunikacji między uczestnikami a organizatorami (m.in. adres e-mail, imię i nazwisko, data urodzenia, opcjonalnie telefon, miasto i dane fakturowe).',
      'Hasła przechowywane są wyłącznie w formie jednokierunkowego skrótu kryptograficznego (Argon2id), a sesje chronione są nieprzezroczystym tokenem SHA-256 w ciasteczku HttpOnly.',
    ],
    paragraphsEn: [
      'We process only data strictly required to operate accounts, fulfill bookings, handle payments and invoices, and enable safe communication between participants and organizers (such as email, name, date of birth, optional phone, city, and billing details).',
      'Passwords are stored exclusively as one-way cryptographic hashes (Argon2id), and sessions are protected by opaque SHA-256 hashed tokens in HttpOnly cookies.',
    ],
  },
  {
    id: 'dane-dzieci',
    headingPl: 'Ochrona danych nieletnich uczestników',
    headingEn: 'Protection of minor participants',
    paragraphsPl: [
      'Profile dzieci (uczestników) są oddzielone od kont logowania i zarządzane wyłącznie przez rodzica lub opiekuna prawnego. Dzieci nie posiadają własnych danych logowania do platformy.',
      'Organizator i przypisany prowadzący otrzymują na liście obecności jedynie dane niezbędne do przeprowadzenia zajęć (imię i nazwisko uczestnika, status obecności oraz adres kontaktowy opiekuna).',
    ],
    paragraphsEn: [
      'Child participant profiles are strictly separated from login accounts and managed solely by the parent or legal guardian. Minors do not hold separate login credentials.',
      'Organizers and assigned instructors receive only roster details necessary to run the session (participant name, attendance status, and guardian contact email).',
    ],
  },
  {
    id: 'cookies-i-analityka',
    headingPl: 'Ciasteczka i prywatność ruchu',
    headingEn: 'Cookies and traffic privacy',
    paragraphsPl: [
      'Serwis wykorzystuje niezbędne ciasteczko sesyjne (kursingo_session) oraz preferencje interfejsu (motyw jasny/ciemny, język PL/EN, zawartość koszyka zapisywana lokalnie w przeglądarce).',
      'Wewnętrzny monitoring obciążenia i ruchu serwisu nie zapisuje surowych adresów IP użytkowników i nie udostępnia danych podmiotom reklamowym.',
    ],
    paragraphsEn: [
      'The platform uses a strictly necessary session cookie (kursingo_session) along with local interface preferences (light/dark theme, PL/EN language, and local cart storage).',
      'Internal traffic monitoring never stores raw user IP addresses and does not share data with third-party advertising networks.',
    ],
  },
  {
    id: 'prawa-uzytkownika',
    headingPl: 'Twoje prawa (RODO)',
    headingEn: 'Your GDPR rights',
    paragraphsPl: [
      'Masz prawo dostępu do swoich danych, ich sprostowania, wycofania zgody marketingowej oraz żądania usunięcia lub anonimizacji konta bezpośrednio w zakładce Konto → Profil.',
      'Dane fakturowe i księgowe związane ze zrealizowanymi zamówieniami mogą być przechowywane przez okres wymagany przepisami prawa podatkowego.',
    ],
    paragraphsEn: [
      'You have the right to access and rectify your personal data, withdraw marketing consent, and request account deletion or anonymization directly in Account → Profile.',
      'Invoice and accounting records tied to settled orders may be retained for the statutory period required by tax law.',
    ],
  },
];

export default function PrivacyPolicyPage() {
  return (
    <LegalDocumentLayout
      badgePl="Prywatność i RODO"
      badgeEn="Privacy & GDPR"
      titlePl="Polityka prywatności"
      titleEn="Privacy Policy"
      leadPl="Jak chronimy dane uczestników, rodziców, dzieci oraz organizatorów korzystających z Kursingo."
      leadEn="How we protect the personal data of participants, parents, children, and organizers using Kursingo."
      updatedDate="2026-12-29"
      sections={SECTIONS}
    />
  );
}
