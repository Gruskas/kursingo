import type { Metadata } from 'next';

import {
  LegalDocumentLayout,
  type LegalSection,
} from '@/components/LegalDocumentLayout';

export const metadata: Metadata = {
  title: 'Regulamin | Kursingo',
  description:
    'Regulamin świadczenia usług platformy Kursingo dla uczestników, rodziców, organizatorów i organizacji.',
};

const SECTIONS: LegalSection[] = [
  {
    id: 'postanowienia-ogolne',
    headingPl: 'Postanowienia ogólne i rola platformy',
    headingEn: 'General provisions and platform role',
    paragraphsPl: [
      'Platforma Kursingo umożliwia wyszukiwanie, porównywanie oraz rezerwowanie zajęć, kursów, warsztatów i karnetów oferowanych przez niezależnych organizatorów oraz organizacje (szkoły, kluby, studia).',
      'Umowa o realizację zajęć zawierana jest bezpośrednio pomiędzy uczestnikiem (lub opiekunem prawnym zapisującym dziecko) a wybranym organizatorem. Kursingo świadczy usługi drogą elektroniczną w zakresie konta, rezerwacji, koszyka, obsługi karnetów oraz czatu grupowego.',
    ],
    paragraphsEn: [
      'Kursingo enables users to discover, compare, and book classes, courses, workshops, and activity passes offered by independent organizers and organizations (schools, clubs, studios).',
      'The contract for delivering an activity is concluded directly between the participant (or legal guardian booking for a minor) and the organizer. Kursingo provides electronic platform services including accounts, bookings, cart checkout, pass management, and group chat.',
    ],
  },
  {
    id: 'konto-i-uczestnicy',
    headingPl: 'Konto użytkownika i profile uczestników',
    headingEn: 'User accounts and participant profiles',
    paragraphsPl: [
      'Założenie konta wymaga podania prawdziwych danych, spełnienia minimalnego wymogu wieku oraz akceptacji niniejszego Regulaminu i Polityki prywatności.',
      'Rodzice i opiekunowie prawni mogą tworzyć oddzielne profile uczestników dla nieletnich dzieci. Dokonując rezerwacji dla dziecka, właściciel konta oświadcza, że posiada uprawnienie do wyrażenia zgody opiekuna prawnego na udział w zajęciach.',
    ],
    paragraphsEn: [
      'Creating an account requires accurate information, meeting the minimum age requirement, and accepting these Terms of Service and Privacy Policy.',
      'Parents and legal guardians may create separate participant profiles for minor children. When booking for a minor, the account holder confirms they have legal authority to provide guardian consent.',
    ],
  },
  {
    id: 'rezerwacje-cykle-karnety',
    headingPl: 'Rezerwacje pojedyncze, cykle i karnety',
    headingEn: 'Single bookings, series enrollments, and passes',
    paragraphsPl: [
      'Użytkownik może rezerwować pojedyncze terminy, zapisywać uczestnika na cały cykl nadchodzących spotkań w grupie lub kupować karnety (pakiety wejść albo karnety czasowe OPEN) ważne przez określony czas.',
      'Wejścia z karnetu rozliczane są automatycznie w momencie rezerwacji i podlegają zasadom polityki anulacji przypisanej do danych zajęć. Zakup karnetu wymaga płatności online.',
    ],
    paragraphsEn: [
      'Users may book individual sessions, enroll a participant in an entire upcoming group cycle, or purchase activity passes (credit packs or time-limited unlimited passes).',
      'Pass credits are deducted atomically upon booking and follow the cancellation policy of the booked activity. Purchasing a pass requires online payment.',
    ],
  },
  {
    id: 'platnosci-rabaty-faktury',
    headingPl: 'Płatności, kody rabatowe, vouchery i faktury',
    headingEn: 'Payments, promo codes, vouchers, and invoices',
    paragraphsPl: [
      'Ceny prezentowane są w kwotach brutto w walucie oferty (domyślnie PLN). W koszyku mogą naliczać się automatyczne zniżki dla rodzeństwa oraz kody rabatowe lub vouchery podarunkowe.',
      'Podczas finalizacji zamówienia użytkownik może zażądać wystawienia faktury, podając poprawne dane nabywcy (w tym numer NIP). Potwierdzenie zamówienia i podsumowanie faktury są dostępne w panelu Konta.',
    ],
    paragraphsEn: [
      'Prices are displayed as gross amounts in the listing currency (PLN by default). Eligible automatic sibling discounts, promo codes, and gift vouchers are calculated transparently at checkout.',
      'During checkout, users may request an invoice by providing accurate billing details (including tax ID / VAT number). Order confirmations and printable invoice summaries are available in the Account panel.',
    ],
  },
  {
    id: 'organizacje-i-zespoly',
    headingPl: 'Konta organizatorów, organizacji i prowadzących',
    headingEn: 'Organizers, organizations, and instructors',
    paragraphsPl: [
      'Organizator może prowadzić działalność jako osoba indywidualna albo jako organizacja zarządzająca zespołem menedżerów i prowadzących. Właściciel organizacji odpowiada za prawdziwość publikowanych ofert, bezpieczeństwo zajęć oraz nadawane uprawnienia członkom zespołu.',
      'Dla zajęć online i hybrydowych organizator przekazuje prywatny link do spotkania, który jest chroniony i udostępniany wyłącznie potwierdzonym uczestnikom w wyznaczonym oknie czasowym.',
    ],
    paragraphsEn: [
      'Organizers may operate as individuals or as organizations managing a team of managers and instructors. The organization owner is responsible for listing accuracy, session safety, and team member permissions.',
      'For online and hybrid activities, organizers supply a private meeting link that is kept confidential and revealed solely to confirmed participants within the configured reveal window.',
    ],
  },
  {
    id: 'czat-i-moderacja',
    headingPl: 'Zasady korzystania z czatu i reklamacje',
    headingEn: 'Chat guidelines and complaints',
    paragraphsPl: [
      'Czat ogólny, grupowy i prywatny służy wyłącznie komunikacji organizacyjnej wokół zajęć. Niedozwolone jest publikowanie treści obraźliwych, spamu lub naruszających prywatność innych uczestników.',
      'Nadużycia można zgłaszać bezpośrednio w interfejsie aplikacji. Reklamacje dotyczące działania platformy rozpatrywane są niezwłocznie, nie później niż w ciągu 14 dni.',
    ],
    paragraphsEn: [
      'General, group, and direct chat threads are dedicated exclusively to activity coordination. Abusive content, spam, or violations of participant privacy are strictly prohibited.',
      'Abuse can be reported directly in the interface. Complaints regarding platform operation are reviewed promptly, no later than within 14 days.',
    ],
  },
];

export default function TermsPage() {
  return (
    <LegalDocumentLayout
      badgePl="Dokument prawny"
      badgeEn="Legal document"
      titlePl="Regulamin platformy Kursingo"
      titleEn="Kursingo Terms of Service"
      leadPl="Zasady korzystania z serwisu, rezerwacji zajęć, karnetów, płatności oraz prowadzenia profilu organizatora i organizacji."
      leadEn="Rules governing platform use, session bookings, passes, payments, and operating organizer or organization workspaces."
      updatedDate="2026-12-29"
      sections={SECTIONS}
    />
  );
}
