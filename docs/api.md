# Dokumentacja API — Kursingo (`kursingo-server`)

Backend aplikacji Kursingo to serwer REST API napisany w **Rust** (`Axum 0.8`, `Tokio`, `SQLx 0.9`, `PostgreSQL 17`), wspierany przez współdzieloną bibliotekę kontraktów i walidacji `kursingo-shared`.

- **Domyślny adres dev:** `http://127.0.0.1:8080`
- **Prefiks zasobów:** `/api/v1` (oraz `/health`, `/health/ready`, `/uploads/{filename}`)
- **Format danych:** JSON (`UTF-8`), uploady obrazów jako surowe bajty (`image/jpeg`, `image/png`, `image/webp`, `image/gif`)
- **Kontrakty (DTO):** `crates/shared/src/`
- **Routing główny:** `crates/server/src/main.rs` oraz `crates/server/src/routes/`

---

## 1. Uwierzytelnianie, sesje i role

- **Mechanizm:** nieprzezroczysty token sesyjny (32 losowe bajty CSPRNG, Base64URL) przesyłany w ciasteczku **`kursingo_session`** (`HttpOnly`, `SameSite=Lax`, `Path=/`, dodatkowo `Secure` w `staging`/`prod`).
- **Przechowywanie w bazie:** wyłącznie hash `SHA-256` tokenu w tabeli `user_sessions` (nigdy surowy token).
- **Hasła:** hashowane za pomocą **Argon2id** z losową solą.
- **Czas życia sesji (TTL):**
  - standardowe konto: **14 dni**,
  - konto z rolą `admin`: **12 godzin**.
- **Role (`roles`):**
  - `customer` — domyślna rola każdego konta,
  - `organizer` — nadawana przy przełączeniu w tryb organizatora (`POST /api/v1/auth/mode`),
  - `admin` — nadawana wyłącznie przez CLI (`just grant-admin <email>`) lub innego administratora; `POST /api/v1/auth/mode` nigdy nie pozwala na eskalację do `admin`.
- **Unieważnianie sesji:** wylogowanie, blokada konta, zmiana hasła lub ręczne unieważnienie przez admina usuwa rekordy w `user_sessions` i rozgłasza zdarzenie na kanale `session_revocations` (zamyka otwarte strumienie SSE).

---

## 2. Bezpieczeństwo, nagłówki i rate limiting

### Ochrona CSRF i CORS
- Wszystkie żądania mutujące (`POST`, `PUT`, `PATCH`, `DELETE`) na trasach chronionych sesją oraz `/api/v1/auth/login` i `/api/v1/auth/register` przechodzą przez middleware `csrf_origin_middleware` (`crates/server/src/security.rs`).
- W `staging`/`prod` wymagany jest poprawny nagłówek `Origin` lub `Referer` zgodny z hostem żądania lub listą `CORS_ALLOWED_ORIGINS`.
- Domyślnie frontend Next.js proxuje `/api/*` pod jednym originem, więc CORS nie jest potrzebny.

### Nagłówki bezpieczeństwa
Każda odpowiedź API zawiera:
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`
- `Strict-Transport-Security: max-age=31536000; includeSubDomains` (tylko poza `dev`)
- Dla `/api/v1/admin/*` dodatkowo: `Cache-Control: no-store, max-age=0` oraz `Pragma: no-cache`.

### Limity żądań (Sliding Window Rate Limiter)

| Limiter | Okno | Limit (`staging` / `prod`) | Limit (`dev`) | Zakres |
| --- | --- | --- | --- | --- |
| `auth_limiter` | 60 s | 15 req / IP | 600 req / IP | `register`, `login`, `DELETE /account`, `PUT /account/password` |
| `upload_limiter` | 60 s | 20 req / IP | 600 req / IP | upload/usunięcie awatara, obrazy zajęć, obrazy czatu |
| `action_limiter` | 60 s | 30 req / IP | 600 req / IP | rezerwacje, checkout, anulowanie, opinie, czat, lista rezerwowa, zgłoszenia, zmiana trybu |
| `admin_read_limiter` | 60 s | 120 req / IP | 120 req / IP | wszystkie `GET /api/v1/admin/*` |
| `admin_write_limiter` | 60 s | 40 req / IP | 40 req / IP | wszystkie mutujące `/api/v1/admin/*` |
| `account_auth_limiter` | 900 s (15 min) | 8 prób / konto | 8 prób / konto | nieudane próby logowania, zmiany hasła, usunięcia konta i re-autoryzacji admina |

Po przekroczeniu limitu API zwraca `429 Too Many Requests` wraz z nagłówkiem `Retry-After` (w sekundach).

---

## 3. Format błędów

Każdy błąd API zwraca spójny JSON (`ApiErrorBody`):

```json
{
  "code": "bad_request",
  "message": "Opis błędu dla użytkownika."
}
```

| Status HTTP | `code` | Znaczenie |
| --- | --- | --- |
| `400` | `bad_request` | Nieprawidłowe dane wejściowe lub walidacja |
| `401` | `unauthorized` | Brak ważnej sesji / błędne dane logowania |
| `403` | `forbidden` | Brak uprawnień (np. rola `admin`/`organizer`, brak ukończonych zajęć pod opinię) |
| `404` | `not_found` | Zasób lub trasa nie istnieje |
| `409` | `conflict` | Konflikt stanu (np. zajęty e-mail, brak wolnych miejsc, blokada ostatniego admina) |
| `429` | `too_many_requests` | Przekroczony rate limit (nagłówek `Retry-After`) |
| `500` | `internal_error` | Nieoczekiwany błąd serwera |
| `503` | `service_unavailable` | Brak dostępnej bazy PostgreSQL (np. funkcja niedostępna w trybie in-memory) |

---

## 4. Spis endpointów

Legenda dostępu: **Public** (bez logowania), **Auth** (wymagana sesja), **Organizer** (rola `organizer`), **Admin** (rola `admin`).

### 4.1. Health & diagnostyka

| Metoda | Ścieżka | Dostęp | Opis |
| --- | --- | --- | --- |
| `GET` | `/health` | Public | Status procesu API (`status`, `service`, `version`, `environment`) |
| `GET` | `/health/ready` | Public | Gotowość bazy danych (`SELECT 1` na PostgreSQL lub tryb in-memory) |
| `POST` | `/api/v1/traffic/event` | Public | Rejestracja odsłony strony lub heartbeat obecności online (bez zapisu surowych IP; wyklucza `/admin/*`) |

### 4.2. Autoryzacja i sesja (`/api/v1/auth`)

| Metoda | Ścieżka | Dostęp | Opis |
| --- | --- | --- | --- |
| `POST` | `/api/v1/auth/register` | Public | Rejestracja konta klienta lub organizatora (`account_mode`: `customer` \| `organizer`, imię, nazwisko, email, hasło, data urodzenia, opcjonalne miasto; dla organizatora także `organization_name`, `organizer_bio`, `organizer_contact_email`, `organizer_website_url`, `organizer_instagram_url`, `organizer_facebook_url`), tworzy domyślnego uczestnika `is_self` i ustawia ciasteczko sesji |
| `POST` | `/api/v1/auth/login` | Public | Logowanie (`email`, `password`), ustawia ciasteczko `kursingo_session` |
| `POST` | `/api/v1/auth/logout` | Auth | Usuwa bieżącą sesję i czyści ciasteczko |
| `GET` | `/api/v1/auth/session` | Public | Zwraca stan sesji (`authenticated`, `user`, `roles`, `active_mode`) |
| `POST` | `/api/v1/auth/mode` | Auth | Przełącza `active_mode` (`customer` \| `organizer`); przy pierwszym przełączeniu nadaje rolę `organizer` i tworzy profil organizatora |

### 4.3. Publiczny katalog i odkrywanie

| Metoda | Ścieżka | Dostęp | Opis |
| --- | --- | --- | --- |
| `GET` | `/api/v1/categories` | Public | Lista kategorii z przetłumaczoną nazwą (`?locale=pl\|en`) i liczbą opublikowanych zajęć |
| `GET` | `/api/v1/cities` | Public | Autouzupełnianie miast (`?q=...`) ze współrzędnymi i liczbą zajęć |
| `GET` | `/api/v1/sitemap` | Public | Lekka lista slugów opublikowanych zajęć i aktywnych organizatorów dla SEO `sitemap.ts` |
| `GET` | `/api/v1/activities` | Public | Paginowana wyszukiwarka zajęć z filtrami, dystansem i sortowaniem (szczegóły poniżej) |
| `GET` | `/api/v1/activities/{slug}` | Public | Pełne szczegóły zajęć: opis, galeria, grupy, terminy z wolnymi miejscami, oceny, dane organizatora (`?locale=pl\|en`) |
| `GET` | `/api/v1/organizers/{slug}` | Public | Publiczny profil organizatora (baner, bio, kontakt, social media, łączna ocena, zajęcia, nadchodzące terminy i ostatnie opinie) |

#### Parametry `GET /api/v1/activities`

| Parametr | Typ | Opis |
| --- | --- | --- |
| `q` | `string` | Wyszukiwanie pełnotekstowe (tytuł, opis, miasto, organizator) |
| `category` | `string` | Slug kategorii (np. `sport`, `languages`, `music`, `dance`, `art`, `coding`, `cooking`) |
| `city` | `string` | Nazwa miasta (normalizacja polskich znaków) |
| `lat`, `lon` | `f64` | Współrzędne użytkownika (dla sortowania `nearest` lub filtra promienia) |
| `radius_km` | `u16` | Promień wyszukiwania w km (z `lat`/`lon` lub znanym `city`) |
| `delivery_mode` | `enum` | `in_person` \| `online` \| `hybrid` |
| `schedule_type` | `enum` | `one_time` (jednorazowe) \| `recurring` (powtarzalne) \| `fixed_term` (na czas określony) |
| `min_price_minor`, `max_price_minor` | `i64` | Zakres ceny w groszach (np. `10000` = 100 zł) |
| `age` | `i16` | Wiek uczestnika w latach |
| `featured` | `bool` | Tylko wyróżnione oferty |
| `only_available` | `bool` | Tylko zajęcia z wolnymi miejscami na nadchodzących terminach |
| `day_of_week` | `u8` | Dzień tygodnia ISO (`1` = poniedziałek .. `7` = niedziela) |
| `date_from`, `date_to` | `YYYY-MM-DD` | Zakres dat nadchodzących terminów |
| `sort` | `enum` | `featured` (domyślnie) \| `nearest` \| `newest` \| `price_asc` \| `price_desc` |
| `page`, `per_page` | `u32` | Paginacja wyników |
| `locale` | `string` | Język nazw kategorii (`pl` \| `en`) |

### 4.4. Opinie, ulubione, lista rezerwowa i zgłoszenia

| Metoda | Ścieżka | Dostęp | Opis |
| --- | --- | --- | --- |
| `GET` | `/api/v1/activities/{slug}/reviews` | Public | Lista opinii o zajęciach, średnia, `can_review` i `can_reply_as_organizer` |
| `POST` | `/api/v1/activities/{slug}/reviews` | Auth | Dodanie lub aktualizacja własnej opinii (`rating: 1..5`, `comment`); wymaga odbytej rezerwacji (`attended` lub zakończonej `confirmed`) |
| `DELETE` | `/api/v1/activities/{slug}/reviews/{id}` | Auth | Usunięcie własnej opinii (lub moderacja przez admina) |
| `GET` | `/api/v1/organizers/{slug}/reviews` | Public | Lista opinii o organizatorze, średnia i uprawnienia |
| `POST` | `/api/v1/organizers/{slug}/reviews` | Auth | Dodanie lub aktualizacja opinii o organizatorze (wymaga odbytej rezerwacji u tego organizatora) |
| `DELETE` | `/api/v1/organizers/{slug}/reviews/{id}` | Auth | Usunięcie własnej opinii o organizatorze |
| `PUT` | `/api/v1/organizer/reviews/{review_id}/reply` | Organizer | Publiczna odpowiedź organizatora na opinię o zajęciach (`{ "reply": "..." }` lub `null`) |
| `PUT` | `/api/v1/organizer/organizer-reviews/{review_id}/reply` | Organizer | Publiczna odpowiedź organizatora na opinię o profilu organizatora |
| `GET` | `/api/v1/favorites` | Auth | Lista zapisanych (ulubionych) zajęć |
| `GET` | `/api/v1/favorites/ids` | Auth | Lekka lista `activity_ids` do podświetlania serduszek na kartach |
| `POST` | `/api/v1/favorites/{activity_id}` | Auth | Dodanie zajęć do ulubionych (`204 No Content`) |
| `DELETE` | `/api/v1/favorites/{activity_id}` | Auth | Usunięcie zajęć z ulubionych (`204 No Content`) |
| `GET` | `/api/v1/waitlist` | Auth | Lista wpisów użytkownika na listach rezerwowych |
| `POST` | `/api/v1/waitlist` | Auth | Zapis na listę rezerwową pełnego terminu (`session_id`, `participant_id`) |
| `DELETE` | `/api/v1/waitlist/{id}` | Auth | Wypisanie się z listy rezerwowej |
| `POST` | `/api/v1/reports` | Auth | Zgłoszenie nadużycia do moderacji (`target_type`: `chat_message` \| `activity` \| `user`, `target_id`, `reason`) |

### 4.5. Rezerwacje i zamówienia

| Metoda | Ścieżka | Dostęp | Opis |
| --- | --- | --- | --- |
| `GET` | `/api/v1/bookings` | Auth | Lista rezerwacji zalogowanego użytkownika |
| `POST` | `/api/v1/bookings` | Auth | Rezerwacja pojedynczego miejsca (`session_id`, `participant_id`) w transakcji z blokadą terminu; automatycznie dołącza do czatu grupowego |
| `POST` | `/api/v1/bookings/checkout` | Auth | Atomowy checkout koszyka (wiele pozycji naraz + utworzenie rekordu `orders` z metodą płatności `blik` \| `card` \| `transfer` \| `on_site` \| `free`) |
| `POST` | `/api/v1/bookings/{id}/cancel` | Auth | Anulowanie rezerwacji przed rozpoczęciem terminu (z automatyczną promocją kolejnej osoby z listy rezerwowej) |
| `POST` | `/api/v1/bookings/{id}/archive` | Auth | Przeniesienie anulowanej lub zakończonej rezerwacji do archiwum użytkownika |
| `POST` | `/api/v1/bookings/{id}/unarchive` | Auth | Przywrócenie zarchiwizowanej rezerwacji na główną listę użytkownika |
| `DELETE` | `/api/v1/bookings/{id}` | Auth | Trwałe usunięcie anulowanej lub zakończonej rezerwacji z listy rezerwacji użytkownika (z zachowaniem danych rozliczeniowych/faktur) |
| `GET` | `/api/v1/orders` | Auth | Historia zamówień użytkownika |

### 4.6. Czat i zdarzenia czasu rzeczywistego (SSE)

Dostęp do każdego wątku wynika wyłącznie z członkostwa w `chat_thread_members`.

| Metoda | Ścieżka | Dostęp | Opis |
| --- | --- | --- | --- |
| `GET` | `/api/v1/chat/events` | Auth | Strumień **Server-Sent Events (`text/event-stream`)** z eventami typu `chat` (limit maks. **5 równoczesnych połączeń** na użytkownika) |
| `GET` | `/api/v1/chat/threads` | Auth | Lista wątków użytkownika (`general`, `group`, `direct`) z podglądem ostatniej wiadomości i licznikiem nieprzeczytanych |
| `GET` | `/api/v1/chat/unread` | Auth | Łączna liczba nieprzeczytanych wiadomości (`{ "unread_total": 0 }`) |
| `GET` | `/api/v1/chat/threads/{id}` | Auth | Szczegóły wątku i lista członków |
| `GET` | `/api/v1/chat/threads/{id}/messages` | Auth | Lista wiadomości wątku (paginacja kursorowa) |
| `POST` | `/api/v1/chat/threads/{id}/messages` | Auth | Wysłanie wiadomości tekstowej i/lub załącznika graficznego |
| `PUT` | `/api/v1/chat/messages/{id}` | Auth | Edycja własnej wiadomości |
| `DELETE` | `/api/v1/chat/messages/{id}` | Auth | Miękkie usunięcie wiadomości |
| `POST` | `/api/v1/chat/threads/{id}/read` | Auth | Oznaczenie wątku jako przeczytany |
| `POST` | `/api/v1/chat/activities/{slug}/direct` | Auth | Utworzenie lub otwarcie prywatnego wątku 1:1 z organizatorem zajęć |
| `POST` | `/api/v1/chat/uploads` | Auth | Upload załącznika obrazkowego do czatu (surowe bajty, maks. 5 MB, maks. 1600 px) |
| `GET` | `/api/v1/chat/uploads/{filename}` | Auth | Pobranie prywatnego obrazu czatu (sprawdza dostęp do wątku) |

### 4.7. Konto, profil, awatar i uczestnicy

| Metoda | Ścieżka | Dostęp | Opis |
| --- | --- | --- | --- |
| `PUT` | `/api/v1/account/profile` | Auth | Aktualizacja danych konta (`display_name`, `preferred_locale`) |
| `PUT` | `/api/v1/account/password` | Auth | Zmiana hasła (wymaga bieżącego hasła, unieważnia inne sesje) |
| `DELETE` | `/api/v1/account` | Auth | Usunięcie lub anonimizacja konta (blokuje usunięcie ostatniego aktywnego admina i kont z nadchodzącymi zapisami jako organizator) |
| `POST` | `/api/v1/account/avatar` | Auth | Upload awatara (surowe bajty, maks. 5 MB, skalowanie do maks. 512 px, zapis w `.data/uploads/av-*`) |
| `DELETE` | `/api/v1/account/avatar` | Auth | Usunięcie awatara |
| `GET` | `/api/v1/participants` | Auth | Lista profili uczestników (profil własny + dzieci) |
| `POST` | `/api/v1/participants` | Auth | Dodanie profilu dziecka / uczestnika |
| `PUT` | `/api/v1/participants/{id}` | Auth | Edycja profilu uczestnika |
| `DELETE` | `/api/v1/participants/{id}` | Auth | Usunięcie profilu uczestnika |

### 4.8. Panel organizatora (`/api/v1/organizer`) i uploady publiczne

| Metoda | Ścieżka | Dostęp | Opis |
| --- | --- | --- | --- |
| `GET` | `/api/v1/organizer/dashboard` | Organizer | Podsumowanie statystyk, zajęć i nadchodzących terminów organizatora |
| `GET` | `/api/v1/organizer/profile` | Organizer | Pobranie własnego profilu organizatora |
| `PUT` | `/api/v1/organizer/profile` | Organizer | Aktualizacja profilu (`display_name`, `slug`, `tagline`, `bio`, `city`, `banner_image_url`, `phone`, `contact_email`, `website_url`, `instagram_url`, `facebook_url`) |
| `GET` | `/api/v1/organizer/activities` | Organizer | Lista wszystkich zajęć organizatora (szkice, opublikowane, zarchiwizowane) |
| `POST` | `/api/v1/organizer/activities` | Organizer | Utworzenie zajęć (obsługuje `schedule_type`: `one_time` \| `recurring` \| `fixed_term`, opcjonalnie `schedule_ends_at`, `one_time_starts_at`/`one_time_ends_at`, `initial_groups` i `gallery_images`; zajęcia jednorazowe i na czas określony po zakończeniu automatycznie trafiają do archiwum) |
| `GET` | `/api/v1/organizer/activities/{id}` | Organizer | Szczegóły zajęć organizatora wraz z grupami i terminami |
| `PUT` | `/api/v1/organizer/activities/{id}` | Organizer | Aktualizacja zajęć |
| `DELETE` | `/api/v1/organizer/activities/{id}` | Organizer | Usunięcie zajęć (gdy brak powiązanych rezerwacji) |
| `POST` | `/api/v1/organizer/activities/{id}/groups` | Organizer | Dodanie nowej grupy |
| `PUT` / `DELETE` | `/api/v1/organizer/groups/{group_id}` | Organizer | Edycja / usunięcie grupy |
| `POST` | `/api/v1/organizer/groups/{group_id}/sessions` | Organizer | Dodanie pojedynczego terminu |
| `POST` | `/api/v1/organizer/groups/{group_id}/sessions/recurring` | Organizer | Generator terminów cyklicznych (do 52 przyszłych terminów naraz) |
| `PUT` / `DELETE` | `/api/v1/organizer/sessions/{session_id}` | Organizer | Edycja / usunięcie terminu |
| `GET` | `/api/v1/organizer/activities/{id}/bookings` | Organizer | Lista uczestników zapisanych na zajęcia (roster) |
| `PUT` | `/api/v1/organizer/bookings/{booking_id}/status` | Organizer | Zmiana statusu zapisu (`confirmed` \| `attended` \| `no_show` \| `cancelled`) |
| `POST` | `/api/v1/organizer/uploads` | Organizer | Upload zdjęcia okładki / galerii / banera (surowe bajty, maks. 5 MB, skalowanie do 1600 px) |
| `GET` | `/uploads/{filename}` | Public | Serwowanie publicznych obrazów (okładki, awatary); blokuje prywatne pliki `chat-*` |

### 4.9. Panel administratora (`/api/v1/admin`)

Wszystkie trasy są chronione przez `require_admin_middleware`, ekstraktor `AdminUser`, osobne limitery read/write oraz nagłówki `no-store`. Każda akcja mutująca wymaga uzasadnienia (`reason`, 3–500 znaków) i zapisuje niezmienny wpis w `admin_audit_log` w tej samej transakcji. Listy zwracają `AdminPageResponse<T>` (`items`, `total`, `page`, `page_size`, domyślnie `25`, maks. `100`).

| Metoda | Ścieżka | Opis |
| --- | --- | --- |
| `GET` | `/api/v1/admin/overview` | Podsumowanie operacyjne, skrót ruchu na stronie i kolejka spraw do decyzji (`?range=7d\|30d`) |
| `GET` | `/api/v1/admin/traffic` | Monitorowanie ruchu na żywo i historycznego: osoby przeglądające, zalogowani vs goście vs boty, wykres, top strony, źródła i urządzenia (`?range=1h\|24h\|7d\|30d`) |
| `GET` | `/api/v1/admin/users` | Paginowana lista użytkowników z wyszukiwaniem i filtrami |
| `GET` | `/api/v1/admin/users/{id}` | Szczegóły użytkownika (role, sesje, aktywność) |
| `PUT` | `/api/v1/admin/users/{id}/active` | Blokowanie / odblokowanie konta |
| `PUT` | `/api/v1/admin/users/{id}/roles` | Zarządzanie rolami (z re-autoryzacją hasłem przy zmianie roli `admin` i ochroną ostatniego admina) |
| `POST` | `/api/v1/admin/users/{id}/sessions/revoke` | Natychmiastowe unieważnienie wszystkich aktywnych sesji użytkownika |
| `GET` | `/api/v1/admin/organizers` | Lista organizatorów z filtrem statusu weryfikacji (`pending`, `needs_info`, `verified`, `rejected`, `suspended`) |
| `GET` | `/api/v1/admin/organizers/{id}` | Szczegóły organizatora wraz z ofertami i statystykami |
| `PUT` | `/api/v1/admin/organizers/{id}/verification` | Zmiana statusu weryfikacji organizatora z notatką i powodem |
| `PUT` | `/api/v1/admin/organizers/{id}/verify` | Kompatybilny endpoint skróconej weryfikacji |
| `GET` | `/api/v1/admin/activities` | Lista ofert z filtrami statusu i wyróżnienia |
| `GET` | `/api/v1/admin/activities/{id}` | Szczegóły oferty w panelu admina |
| `PUT` | `/api/v1/admin/activities/{id}/status` | Zmiana statusu oferty (`draft` \| `published` \| `archived`) |
| `PUT` | `/api/v1/admin/activities/{id}/featured` | Wyróżnienie / cofnięcie wyróżnienia oferty |
| `GET` | `/api/v1/admin/orders` | Lista zamówień i statusów płatności (tylko do odczytu) |
| `GET` | `/api/v1/admin/orders/{id}` | Szczegóły zamówienia |
| `GET` | `/api/v1/admin/reviews` | Moderacja opinii (`?kind=activity\|organizer`, filtr oceny i frazy) |
| `DELETE` | `/api/v1/admin/reviews/{kind}/{id}` | Usunięcie opinii z audytem (`kind`: `activity` \| `organizer`) |
| `GET` / `POST` | `/api/v1/admin/categories` | Lista i tworzenie kategorii |
| `PUT` / `DELETE` | `/api/v1/admin/categories/{id}` | Edycja i usuwanie kategorii |
| `GET` | `/api/v1/admin/reports` | Kolejka zgłoszeń moderacyjnych |
| `GET` | `/api/v1/admin/reports/{id}` | Szczegóły zgłoszenia wraz z podglądem zgłaszanego zasobu |
| `PUT` | `/api/v1/admin/reports/{id}/assign` | Przypisanie zgłoszenia do siebie / zwolnienie |
| `POST` / `PUT` | `/api/v1/admin/reports/{id}/resolve` (oraz `PUT /reports/{id}`) | Rozwiązanie zgłoszenia z opcjonalną atomową akcją (`none`, `soft_delete_message`, `archive_activity`, `draft_activity`, `suspend_user`) |
| `GET` | `/api/v1/admin/audit` | Niezmienny dziennik działań administracyjnych (`admin_audit_log`) |

---

## 5. Konfiguracja i tryby bazy danych

| Zmienna | Domyślna | Opis |
| --- | --- | --- |
| `APP_ENV` | `dev` | `dev` \| `staging` \| `prod` |
| `API_HOST`, `API_PORT` | `127.0.0.1`, `8080` | Adres i port nasłuchiwania serwera |
| `DATABASE_URL` | *(brak w dev)* | Połączenie PostgreSQL; wymagane w `staging`/`prod` |
| `EMBEDDED_PG_PORT` | `5439` | Port lokalnego PostgreSQL 17 w `.data/postgres` (wymaga feature `embedded-db`) |
| `DB_MAX_CONNECTIONS` | `10` | Rozmiar puli połączeń SQLx |
| `DB_AUTO_MIGRATE` | `false` | Automatyczne migracje przy zewnętrznym `DATABASE_URL` (w `embedded-db` zawsze włączone) |
| `DB_SEED_DEMO` | `false` | Opcjonalny podstawowy seed z `crates/server/src/db/seed.rs` (zalecane jest `just seed`) |
| `ALLOW_IN_MEMORY_DB` | `false` | Ulotny magazyn w pamięci (`dev_store.rs`, tylko do testów smoke w `dev`) |
| `CORS_ALLOWED_ORIGINS` | *(puste)* | Lista originów rozdzielona przecinkami (tylko dla ruchu cross-origin) |
| `TRUSTED_PROXY_HOPS` | `0` | Liczba zaufanych reverse proxy przed API (do odczytu `X-Forwarded-For`) |
| `ALLOW_SANDBOX_PAYMENTS` | `true` (poza `prod`) | Włącza symulowane płatności checkout w środowiskach nieprodukcyjnych |
| `RUST_LOG` | `info,kursingo_server=debug,tower_http=info` | Filtr logów `tracing-subscriber` |
