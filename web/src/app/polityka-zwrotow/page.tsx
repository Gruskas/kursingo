import type { Metadata } from 'next';

import {
  LegalDocumentLayout,
  type LegalSection,
} from '@/components/LegalDocumentLayout';

export const metadata: Metadata = {
  title: 'Polityka anulacji i zwrotów | Kursingo',
  description:
    'Zasady bezpłatnego anulowania rezerwacji, zwrotów płatności, wejść z karnetów oraz odwoływania terminów przez organizatora.',
};

const SECTIONS: LegalSection[] = [
  {
    id: 'progi-anulacji',
    headingPl: 'Rodzaje polityk anulacji',
    headingEn: 'Cancellation policy tiers',
    paragraphsPl: [
      'Każda oferta zajęć posiada jasno oznaczoną politykę anulacji ustaloną przez organizatora i utrwaloną w momencie zakupu: Elastyczna (bezpłatny zwrot do rozpoczęcia zajęć), Standardowa 24h (bezpłatny zwrot do 24 godzin przed startem), Zaostrzona 48h (do 48 godzin przed startem), Własny próg godzinowy lub Bezzwrotna.',
      'Ewentualna późniejsza zmiana polityki przez organizatora nie wpływa na rezerwacje dokonane wcześniej — każda rezerwacja zachowuje warunki obowiązujące w chwili jej opłacenia.',
    ],
    paragraphsEn: [
      'Every activity listing clearly displays its cancellation policy configured by the organizer and snapshotted at booking time: Flexible (free refund until session start), Standard 24h (up to 24 hours before start), Strict 48h (up to 48 hours before start), Custom hours, or Non-refundable.',
      'Subsequent policy changes by an organizer never affect existing reservations — every booking honors the exact terms active when it was confirmed.',
    ],
  },
  {
    id: 'anulowanie-przez-uczestnika',
    headingPl: 'Anulowanie rezerwacji przez uczestnika',
    headingEn: 'Cancellation by participant',
    paragraphsPl: [
      'Anulowanie w oknie bezpłatnego zwrotu powoduje automatyczny zwrot opłaconej kwoty (albo zwrot 1 wejścia na karnet, jeśli rezerwacja była zrealizowana karnetem) oraz zwolnienie miejsca dla kolejnej osoby z listy rezerwowej.',
      'Anulowanie po upływie terminu bezpłatnej anulacji (lub przy ofercie bezzwrotnej) nadal pozwala zwolnić miejsce w grupie, jednak środki ani wykorzystane wejście z karnetu nie podlegają automatycznemu zwrotowi.',
    ],
    paragraphsEn: [
      'Cancelling within the free cancellation window automatically refunds the paid amount (or returns 1 pass credit when booked with a pass) and promotes the next participant from the waitlist.',
      'Cancelling after the free window expires (or for non-refundable listings) still releases the seat for others, but the payment or pass credit is not automatically refunded.',
    ],
  },
  {
    id: 'odwolanie-przez-organizatora',
    headingPl: 'Odwołanie lub przełożenie terminu przez organizatora',
    headingEn: 'Cancellation or rescheduling by organizer',
    paragraphsPl: [
      'Jeżeli organizator odwoła konkretny termin zajęć, wszystkie opłacone rezerwacje oraz wejścia z karnetów na ten termin podlegają pełnemu, automatycznemu zwrotowi — niezależnie od polityki anulacji oferty.',
      'Uczestnicy otrzymują jednocześnie automatyczny komunikat na czacie grupowym z powodem odwołania lub nowym terminem przełożonych zajęć.',
    ],
    paragraphsEn: [
      'If an organizer cancels a session, all paid reservations and redeemed pass credits for that session are automatically refunded in full — regardless of the listing’s cancellation policy.',
      'Participants also receive an instant announcement in the group chat stating the cancellation reason or the new rescheduled date and time.',
    ],
  },
  {
    id: 'vouchery-i-karnety',
    headingPl: 'Zwroty przy voucherach i karnetach',
    headingEn: 'Refunds for vouchers and passes',
    paragraphsPl: [
      'W przypadku pełnego zwrotu zamówienia opłaconego z użyciem vouchera podarunkowego wykorzystana kwota automatycznie wraca na saldo tego vouchera.',
      'Zwrócone wejście z pakietu karnetowego wydłuża dostępność wejść w ramach pierwotnego terminu ważności karnetu i jest widoczne w historii operacji karnetu w zakładce Konto → Karnety.',
    ],
    paragraphsEn: [
      'When an order paid using a gift voucher is fully refunded, the redeemed balance is automatically restored to that gift voucher.',
      'Returned pass credits remain usable within the pass’s original validity period and are logged transparently in Account → Passes.',
    ],
  },
];

export default function RefundPolicyPage() {
  return (
    <LegalDocumentLayout
      badgePl="Anulacje i zwroty"
      badgeEn="Cancellations & refunds"
      titlePl="Polityka anulacji i zwrotów"
      titleEn="Cancellation & Refund Policy"
      leadPl="Przejrzyste zasady bezpłatnego odwoływania zapisów, zwrotów wejść z karnetów oraz ochrony uczestnika w razie odwołania terminu."
      leadEn="Clear rules on free booking cancellations, pass credit returns, and participant protection when sessions are cancelled."
      updatedDate="2026-12-29"
      sections={SECTIONS}
    />
  );
}
