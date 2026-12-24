# Analiza produktu Kursingo i propozycje rozwoju

## Zakres

Przegląd statyczny README, aplikacji Next.js, klienta API, tras Axum, migracji PostgreSQL, konfiguracji testów i wybranych elementów bezpieczeństwa. To analiza kodu i funkcji, nie audyt działającej strony w przeglądarce, pełny audyt bezpieczeństwa ani porada prawna.

## Podsumowanie

Kursingo jest dwustronnym marketplace’em zajęć, kursów i warsztatów. Organizator publikuje ofertę, grupy i terminy, a uczestnik wyszukuje zajęcia, zapisuje siebie lub dziecko, zarządza rezerwacją i kontaktuje się z organizatorem. Projekt obejmuje już katalog, rezerwacje, listę rezerwową, opinie, profile organizatorów, czat i narzędzia administracyjne.

Najważniejszy następny krok to domknięcie zaufanego procesu rezerwacji: jasne zasady płatności i anulowania, powiadomienia, użyteczna lista rezerwowa oraz wiarygodność opinii. Następnie warto poprawić odkrywanie ofert — obecne sekcje „Polecane” i „Blisko Ciebie” są prostymi wyborami z tej samej, ograniczonej listy, a nie personalizowanymi rekomendacjami.

## Ogólna idea i główna ścieżka użytkownika

1. Organizator tworzy ofertę: tytuł, kategorię, grupę wiekową, opis, lokalizację lub tryb online, cenę, okładkę i galerię.
2. Organizator dodaje grupy, limity miejsc i pojedyncze lub cykliczne terminy.
3. Użytkownik filtruje katalog, sprawdza szczegóły i wybiera termin oraz profil uczestnika.
4. Rezerwacja trafia do panelu użytkownika, a konto może uzyskać dostęp do czatu ogólnego i czatu grupy.
5. Organizator zarządza terminami i listą zapisów; administrator obsługuje weryfikację organizatorów, publikację, kategorie i zgłoszenia.

Odbiorcami są zarówno rodzice rezerwujący zajęcia dla dzieci, jak i dorośli zapisujący się samodzielnie. To połączenie lokalnego katalogu, rezerwacji i komunikacji — nie tylko strona ogłoszeniowa.

## Co już jest zaimplementowane

| Obszar | Obecne funkcje |
|---|---|
| Odkrywanie | Strona główna z kategoriami i sekcjami ofert; wyszukiwarka z frazą, miastem, kategorią, wiekiem, trybem, ceną, dniem tygodnia, zakresem dat, dostępnością, sortowaniem i paginacją. Filtry są odzwierciedlone w URL. |
| Oferta | Szczegóły zajęć, grupy i terminy, wiek, cena i zasady dostępności; publiczny profil organizatora; oceny i komentarze. |
| Zdjęcia i kalendarz | Okładka i galeria do 10 zdjęć; eksport terminu do pliku `.ics` i link do Google Calendar. |
| Konto uczestnika | Rezerwacje, ulubione, lista rezerwowa, profile uczestników, w tym profil własny i profile dzieci; anulowanie rezerwacji przed rozpoczęciem terminu. |
| Panel organizatora | Szkice i publikacja ofert, cennik, grupy, pojemność, pojedyncze i cykliczne terminy, lista uczestników, aktualizacja statusu rezerwacji, profil publiczny. Generator pozwala utworzyć do 52 przyszłych terminów naraz. |
| Komunikacja | Czaty ogólne, grupowe i prywatne; strumień zdarzeń SSE, liczniki nieprzeczytanych wiadomości, edycja i usuwanie wiadomości, zdjęcia oraz zgłaszanie treści. Dostęp do czatu wynika z członkostwa w wątku. |
| Administracja | Przegląd użytkowników, organizatorów, ofert, kategorii i zgłoszeń; ręczna weryfikacja organizatora, blokowanie kont, zmiana statusu oferty, wyróżnianie i moderacja zgłoszeń. |
| UI i platforma | Next.js 16, React 19 i TypeScript; API w Rust/Axum; PostgreSQL/SQLx; motyw jasny/ciemny; responsywny układ; obsługa `prefers-reduced-motion` dla animacji. |

## Mocne strony obecnej implementacji

- Rezerwacja sprawdza limit miejsc w transakcji i blokuje wybrany termin przed równoległym zapisem. To dobry fundament przeciwko sprzedaży większej liczby miejsc niż dostępna.
- Konto używa losowego tokenu sesji, przechowuje jego hash, a surowy token trafia do ciasteczka `HttpOnly`. Sesja ma określony czas życia.
- API ustawia m.in. nagłówki `X-Content-Type-Options`, `X-Frame-Options` i `Referrer-Policy`.
- Po rezerwacji użytkownik jest dodawany do odpowiednich czatów w ramach tej samej transakcji.
- Wyszukiwarka zachowuje filtry w URL, a niektóre strony ofert i organizatorów generują dynamiczny tytuł i opis.
- Są stany ładowania, błędy, ponowne próby w wybranych widokach i lokalne dane demonstracyjne.

## Rekomendacje według priorytetu

### P0 — decyzje i domknięcie rezerwacji

#### 1. Ustalić model płatności i zasady anulowania

Endpoint tworzący rezerwację od razu zapisuje ją jako potwierdzoną oraz utrwala cenę. Nie znalazłem w projekcie przepływu checkoutu ani integracji płatniczej. W schemacie organizatora istnieje prowizja `commission_bps` z domyślną wartością 200 punktów bazowych, ale bez przepływu płatności nie widać, jak ma być rozliczana.

**Do ustalenia:**

- Czy płatność odbywa się w aplikacji, czy bezpośrednio u organizatora?
- Kto pobiera prowizję i kiedy następuje wypłata?
- Jaki jest termin bezkosztowego anulowania i kto obsługuje zwrot?
- Co dzieje się po zmianie lub odwołaniu terminu przez organizatora?

Jeśli płatność pozostaje poza aplikacją, pokaż tę informację przed potwierdzeniem rezerwacji. Jeśli ma być online, zaprojektuj osobno status rezerwacji, status płatności, timeout na opłacenie miejsca, webhooki, idempotencję i zwroty. Nie oznaczaj płatności jako zrealizowanej wyłącznie dlatego, że istnieje rezerwacja.

#### 2. Dodać odzyskiwanie konta i komunikację transakcyjną

W bazie są kolumny `email_verified_at` i tabela `password_reset_tokens`, ale nie znalazłem odpowiadających im tras API ani ekranów frontendowych. Rejestracja od razu tworzy sesję; w projekcie nie znalazłem też warstwy wysyłającej e-maile.

**Proponowane minimum:** potwierdzenie adresu e-mail, reset hasła, potwierdzenie rezerwacji, anulowanie i zmianę terminu, przypomnienie przed zajęciami. Proces resetu powinien używać jednorazowych, wygasających tokenów i nie ujawniać, czy dany adres istnieje.

#### 3. Automatyzować listę rezerwową

Obecnie można dołączyć do listy, wyświetlić swoje wpisy i się wypisać. Migracja przewiduje `notified_at`, ale w aktualnej obsłudze listy nie znalazłem promocji zwolnionego miejsca ani wysyłki powiadomienia.

**Propozycja:** po anulowaniu automatycznie zaoferować miejsce pierwszej osobie z listy, z krótkim czasem na potwierdzenie. Po wygaśnięciu oferty przejść do następnej osoby. Powiadomienie powinno wskazywać konkretny termin, uczestnika i deadline.

### P1 — wiarygodność i bezpieczeństwo marketplace’u

#### 4. Powiązać opinie z odbytymi zajęciami

Backend dopuszcza opinię od osoby z rezerwacją `confirmed` lub `attended`. Ponieważ warunek nie sprawdza, czy termin już się odbył, opinię można wystawić przed zajęciami.

**Propozycja:** przyjmować opinię po oznaczeniu udziału jako `attended` albo po zakończeniu terminu; w karcie opinii dodać znacznik „potwierdzony udział”. Rozważyć odpowiedź organizatora i ścieżkę zgłoszenia opinii. Obecna weryfikacja organizatorów jest ręcznie dostępna dla administratora; warto opisać kryteria przyznania i cofnięcia odznaki.

#### 5. Chronić dane profili rodzinnych

Profile uczestników przechowują rok urodzenia i „notatki dla organizatora”; przykłady w UI obejmują alergie i ważne uwagi. To dane o dzieciach i potencjalnie informacje wrażliwe.

**Propozycja:** wyjaśnić, kiedy i komu notatki są udostępniane; ograniczyć ich zakres; dodać czytelne zgody i retencję; udostępnić eksport i usunięcie konta. W bieżących tras API widzę usuwanie profilu uczestnika, ale nie znalazłem samodzielnej ścieżki usunięcia całego konta ani stron regulaminu i polityki prywatności w `web/src/app`.

### P1 — lepsze odkrywanie ofert i konwersja

#### 6. Zmienić logikę „Polecanych” i „Blisko Ciebie”

Strona główna pobiera listę 24 ofert. „Wyróżnione” wybiera oferty oznaczone przez administratora, a jeśli ich nie ma — pierwsze pozycje listy. „Polecane” pobiera następne pozycje z tej samej listy, a „Blisko Ciebie” filtruje tę listę po ręcznie wybranym mieście lub trybie online. To nie jest jeszcze personalizacja ani wyszukiwanie geograficzne.

**Propozycja:** na start zmienić nazwy na takie, które nie obiecują personalizacji; później rankingować po dopasowaniu do wybranego miasta, wieku i kategorii, dostępności miejsc, świeżości oraz jakości opinii. Dodać zapisane wyszukiwania i alerty o nowych terminach. Wyszukiwarka ma wiele widocznych filtrów — na telefonie warto przenieść filtry dodatkowe do rozwijanego panelu i pozwolić usuwać je pojedynczo.

#### 7. Uzupełnić odkrywanie lokalne tylko wtedy, gdy jest ważne dla oferty

Obecnie organizer podaje miasto i adres, ale ostatnia migracja usuwa współrzędne geograficzne z tabeli zajęć. Nie ma podstaw do wiarygodnego sortowania po dystansie. Jeśli najważniejsze są zajęcia stacjonarne, można rozważyć geokodowanie i mapę z przybliżoną lokalizacją. Dokładnego adresu nie należy ujawniać szerzej, niż wymaga tego wybrany model rezerwacji.

### P1 — pozyskiwanie uczestników i wartość dla organizatora

#### 8. Rozszerzyć SEO i udostępnianie ofert

Oferty i profile organizatorów mają dynamiczne tytuły i opisy, ale nie znalazłem metadanych Open Graph, sitemap ani danych strukturalnych. Strona główna pobiera katalog po stronie klienta.

**Propozycja:** dodać obraz i metadane do udostępniania, canonical URL, sitemap, dane strukturalne dla zajęć i organizatorów oraz serwerowo renderowane najważniejsze treści katalogu. Sprawdzić, jak oferta wygląda w Google i w podglądzie linku w komunikatorze.

#### 9. Rozwinąć panel organizatora o mierzalne wyniki

Panel ma podstawowe liczniki ofert, grup, terminów i rezerwacji. Przydatne kolejne miary to obłożenie terminów, liczba anulowań, konwersja odsłona → rezerwacja, powracający uczestnicy i — po wdrożeniu płatności — przychód netto. Przy zmianie terminu lub statusu warto wysyłać komunikat do zapisanych osób.

#### 10. Ułatwić publikację i zwiększyć jakość ofert

Edytor już ma cennik, okładkę, galerię do 10 zdjęć, opis, grupy i terminy cykliczne. Można dodać checklistę kompletności oferty, podgląd strony przed publikacją i krótkie podpowiedzi: co jest w cenie, dla kogo są zajęcia, co zabrać, jak wygląda rezygnacja i czy są wolne miejsca. To poprawia jakość katalogu bez dokładania kolejnego dużego modułu.

### P2 — skalowanie i jakość operacyjna

#### 11. Dodać automatyczne testy ścieżek użytkownika

`just test` uruchamia testy Rust, lint frontendu i `tsc`. W manifestcie frontendu nie ma osobnego skryptu testów UI/E2E. Warto zabezpieczyć automatycznie trzy krytyczne ścieżki:

- rejestracja/logowanie → rezerwacja → anulowanie;
- wyczerpanie limitu → dołączenie i opuszczenie listy rezerwowej;
- organizator publikuje ofertę → tworzy terminy → aktualizuje listę uczestników.

Dodatkowo testy obciążenia równoległych zapisów powinny potwierdzać, że limit miejsc nie zostanie przekroczony.

#### 12. Rozważyć mapę, płatności i pakiety jako osobne decyzje produktowe

Mapa ma sens, jeśli większość oferty jest stacjonarna i dystans jest istotny; płatności online mają sens, jeśli platforma ma odpowiadać za pobranie opłaty i prowizję; pakiety mają sens, jeśli użytkownik kupuje cały cykl zajęć, a nie pojedyncze terminy. Każdy z tych modułów zmienia zasady rezerwacji i powinien wynikać z modelu biznesowego, nie być dodany wyłącznie dlatego, że jest technicznie możliwy.

## Proponowana kolejność prac

### Etap 1 — zaufana rezerwacja

1. Ustalić model płatności i warunki anulowania.
2. Dodać odzyskiwanie konta i e-maile transakcyjne.
3. Domknąć automatyczną obsługę listy rezerwowej.
4. Ograniczyć opinie do zakończonych zajęć i dopisać zasady weryfikacji organizatora.
5. Opisać prywatność danych uczestników i dodać brakujące strony prawne.

### Etap 2 — odkrywanie i konwersja

1. Poprawić nazwy i ranking sekcji na stronie głównej.
2. Uprościć filtry mobilne, dodać zapisane wyszukiwania i alerty.
3. Rozszerzyć metadane i udostępnianie ofert.
4. Dodać podgląd oferty i checklistę dla organizatora.

### Etap 3 — wzrost platformy

1. Dodać analitykę organizatora i komunikację zmian terminów.
2. Na podstawie użycia zdecydować o mapie, płatnościach, pakietach i rozliczeniu prowizji.
3. Dodać testy E2E krytycznych przepływów oraz obserwowalność produkcyjną.

## Decyzje biznesowe do podjęcia

| Decyzja | Dlaczego wpływa na produkt |
|---|---|
| Płatność w aplikacji czy u organizatora? | Określa status rezerwacji, checkout, zwroty, prowizję i obsługę sporów. |
| Start lokalny w jednym regionie czy od razu cały kraj i online? | Decyduje o priorytecie mapy, filtrowania po dystansie i sekcji „w okolicy”. |
| Kiedy można anulować i co dzieje się z opłatą? | Użytkownik potrzebuje jasnej informacji przed rezerwacją; organizator potrzebuje przewidywalnych zasad. |
| Opinia po rezerwacji czy dopiero po uczestnictwie? | Wpływa na wiarygodność ocen i bezpieczeństwo decyzji kolejnych użytkowników. |
| Co dokładnie oznacza „zweryfikowany organizator”? | Odznaka jest widoczna w UI i powinna odpowiadać powtarzalnemu procesowi. |

## Główne źródła w repozytorium

- Opis produktu i architektura: `README.md`, `Cargo.toml`, `web/package.json`, `justfile`.
- Strona główna i odkrywanie: `web/src/app/page.tsx`, `web/src/components/HeroSection.tsx`, `web/src/components/HomeSections.tsx`, `web/src/components/SearchPageClient.tsx`.
- Szczegóły, kalendarz i opinie: `web/src/components/activity/ActivityDetailPageClient.tsx`, `web/src/components/activity/ActivityReviewsSection.tsx`, `web/src/lib/calendar.ts`.
- Konto i dane uczestników: `web/src/components/account/AccountPageClient.tsx`, `web/src/components/account/AccountParticipantsTab.tsx`.
- Organizator i administrator: `web/src/components/organizer/OrganizerPageClient.tsx`, `web/src/components/organizer/ActivityEditor.tsx`, `web/src/components/organizer/ActivityPanels.tsx`, `web/src/components/organizer/RosterPanel.tsx`, `web/src/components/admin/AdminPageClient.tsx`.
- API i bezpieczeństwo: `crates/server/src/main.rs`, `crates/server/src/routes/auth.rs`, `crates/server/src/routes/bookings.rs`, `crates/server/src/routes/engagement.rs`, `crates/server/src/routes/chat.rs`, `crates/server/src/routes/admin.rs`, `crates/server/src/auth/session.rs`.
- Schemat danych: `migrations/202612200001_initial_schema.sql`, `migrations/202612200003_auth_sessions.sql`, `migrations/202612240001_marketplace_features_and_chat_v2.sql`, `migrations/202612240002_drop_activity_coordinates.sql`.
