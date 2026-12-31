# Dokumentacja Frontendu — Kursingo (`kursingo-web`)

Frontend Kursingo znajduje się w katalogu `web/` i jest zbudowany w **Next.js 16 (App Router)**, **React 19**, **TypeScript 5** oraz **Tailwind CSS v4** (`@tailwindcss/turbopack`).

- **Domyślny adres dev:** `http://127.0.0.1:3000`
- **Uruchomienie:** `just dev` (całość) lub `just web` (tylko frontend -> `API_ORIGIN`)
- **Sprawdzenie kodu:** `just test` (albo `npm --prefix web run lint` i `npm --prefix web run typecheck`)
- **Build produkcyjny:** `npm --prefix web run build` → `npm --prefix web run start`

---

## 1. Architektura proxy (Same-Origin BFF)

Przeglądarka **nigdy nie łączy się bezpośrednio z portem `:8080`**. Cały ruch do API przechodzi przez Next.js Route Handlers w `web/src/lib/proxy.ts`:

| Trasa w Next.js | Cel w Rust API | Plik |
| --- | --- | --- |
| `/api/*` | `${API_ORIGIN}/api/*` | `web/src/app/api/[...path]/route.ts` |
| `/uploads/*` | `${API_ORIGIN}/uploads/*` | `web/src/app/uploads/[...path]/route.ts` |
| `/health`, `/health/*` | `${API_ORIGIN}/health*` | `web/src/app/health/route.ts`, `web/src/app/health/[...path]/route.ts` |

**Dlaczego Route Handlers zamiast `next.config.ts rewrites()`?**
- `process.env.API_ORIGIN` jest odczytywane w **czasie uruchomienia (runtime)**, a nie wypalane przy `next build`.
- Ciasteczka sesyjne `kursingo_session` (`HttpOnly`, `SameSite=Lax`) działają w jednym originie bez konfiguracji CORS.
- Wspiera streaming SSE (`/api/v1/chat/events`), surowe uploady binarne obrazów oraz pełne przekazywanie `Set-Cookie`, `ETag`, `Cache-Control` i `Retry-After`.
- Nagłówki `X-Forwarded-*` są przekazywane bezpiecznie zgodnie z `TRUSTED_PROXY_HOPS`.
- Gdy serwer API jest niedostępny, proxy zwraca `502` z kodem `upstream_unreachable`.

### Nagłówki bezpieczeństwa (`web/next.config.ts`)
Next.js dokłada do wszystkich odpowiedzi:
- `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=(self)` (zezwala na geolokalizację dla filtra „Najbliżej Ciebie”)
- `Content-Security-Policy` (`default-src 'self'`, `img-src 'self' blob:`, `connect-src 'self'`, `frame-ancestors 'none'`)
- `Strict-Transport-Security` w buildzie produkcyjnym.

---

## 2. Mapa tras (App Router — `web/src/app/`)

### Strony publiczne i SEO
| Ścieżka | Plik | Rola |
| --- | --- | --- |
| `/` | `app/page.tsx` | Strona główna (hero z paralaksą, kategorie, sekcje polecanych i najbliższych zajęć) |
| `/szukaj` | `app/szukaj/page.tsx` | Wyszukiwarka katalogu (`force-dynamic` SSR; filtry zsynchronizowane z URL, geolokalizacja, sortowanie, paginacja) |
| `/zajecia/[slug]` | `app/zajecia/[slug]/page.tsx` | Szczegóły zajęć (galeria, grupy, terminy, rezerwacja/koszyk, eksport `.ics`/Google Calendar, opinie, boks organizatora) |
| `/organizator/[slug]` | `app/organizator/[slug]/page.tsx` | Publiczny profil organizatora (baner, kontakt, social media, oferty, nadchodzące terminy, opinie) |
| `/dla-organizatorow` | `app/dla-organizatorow/page.tsx` | Strona informacyjna dla nowych organizatorów |
| `/robots.ts`, `/sitemap.ts`, `/manifest.ts`, `/not-found.tsx` | `app/*.ts(x)` | Metadane SEO, dynamiczna mapa strony z `/api/v1/sitemap`, manifest PWA i strona 404 |

### Autoryzacja i konto uczestnika
| Ścieżka | Plik | Rola |
| --- | --- | --- |
| `/logowanie` | `app/logowanie/page.tsx` | Logowanie (`AuthShell` + `LoginPageClient`) |
| `/rejestracja` | `app/rejestracja/page.tsx` | Rejestracja konta (`AuthShell` + `RegisterPageClient`) |
| `/konto` | `app/konto/page.tsx` | Panel użytkownika z zakładkami: rezerwacje, ulubione, uczestnicy (dzieci/własny), profil i zmiana hasła/usunięcie konta |
| `/koszyk` | `app/koszyk/page.tsx` | Koszyk rezerwacji i wielopozycyjny checkout (`/api/v1/bookings/checkout`) |
| `/wiadomosci` | `app/wiadomosci/page.tsx` | Czat na żywo (wątki ogólne, grupowe i prywatne 1:1, obrazy, edycja/usuwanie, zgłaszanie) |

### Panel organizatora
| Ścieżka | Plik | Rola |
| --- | --- | --- |
| `/organizer` | `app/organizer/page.tsx` | Workspace organizatora: dashboard, profil publiczny, edytor zajęć, grupy, terminy (pojedyncze i cykliczne), lista uczestników (roster) i odpowiedzi na opinie |

### Panel administratora (`/admin/*`, wspólny `app/admin/layout.tsx`)
| Ścieżka | Rola |
| --- | --- |
| `/admin` | Przegląd operacyjny, statystyki i kolejka spraw wymagających decyzji |
| `/admin/zgloszenia`, `/admin/zgloszenia/[id]` | Kolejka zgłoszeń moderacyjnych, przypisywanie i akcje atomowe |
| `/admin/organizatorzy`, `/admin/organizatorzy/[id]` | Weryfikacja organizatorów (`pending` / `needs_info` / `verified` / `rejected` / `suspended`) |
| `/admin/zajecia`, `/admin/zajecia/[id]` | Moderacja ofert, zmiana statusu i wyróżnianie |
| `/admin/uzytkownicy`, `/admin/uzytkownicy/[id]` | Zarządzanie kontami, rolami, blokadami i unieważnianiem sesji |
| `/admin/opinie` | Moderacja opinii o zajęciach i organizatorach |
| `/admin/platnosci` | Przegląd zamówień i statusów płatności (read-only) |
| `/admin/kategorie` | Zarządzanie kategoriami katalogu |
| `/admin/dziennik` | Podgląd niezmiennego dziennika audytu (`admin_audit_log`) |

---

## 3. Struktura katalogów `web/src/`

```text
web/src/
├── app/                   # Trasy App Router (strony SSR, layouty, route handlery proxy)
├── components/
│   ├── design-system/     # Bazowe prymitywy UI: Button, Card, Badge, Modal, Layout, icons
│   ├── account/           # Zakładki panelu /konto (Bookings, Favorites, Participants, Profile)
│   ├── activity/          # Widok /zajecia/[slug] i sekcja opinii zajęć
│   ├── admin/             # AdminShell, paginacja, dialog uzasadnienia, badge statusów
│   ├── auth/              # AuthShell, LoginPageClient, RegisterPageClient
│   ├── cart/              # CartPageClient
│   ├── chat/              # ChatPageClient
│   ├── organizer/         # ActivityEditor, ActivityPanels, ProfileSection, publiczny profil i opinie
│   └── *.tsx              # Komponenty globalne: Navbar, Footer, LiveActivityCard, SearchPageClient, Home*, Badge*
├── lib/                   # Klient API, proxy, typy, SSE czatu, koszyk, ulubione, i18n, formatowanie, SEO
└── providers/             # Konteksty React: ThemeProvider, LocaleProvider, AuthProvider
```

---

## 4. Providery, stan globalny i klucze `localStorage`

Hierarchia providerów w `web/src/app/layout.tsx`:

```text
ThemeProvider
  └── LocaleProvider
        └── AuthProvider
              └── {children}
```

| Provider / Moduł | Rola | Klucze w przeglądarce |
| --- | --- | --- |
| `ThemeProvider` + `lib/theme-script.ts` | Tryb jasny/ciemny bez migotania przy starcie (inline script w `<head>` + `window.__kursingoTheme`) | `localStorage`: `kursingo_theme` |
| `LocaleProvider` + `lib/i18n.ts` | Dwujęzyczność **PL / EN** przez hook `useLocale()` (`tr(pl, en)`, `locale`) oraz `translateCategoryName` | `localStorage` + cookie: `kursingo_locale` |
| `AuthProvider` | Stan sesji z `/api/v1/auth/session`, przełączanie trybu `customer` ↔ `organizer` z animacją przejścia, wylogowanie i czyszczenie koszyka | `localStorage`: `kursingo_account_mode` |
| `lib/cart.ts` | Reaktywny koszyk rezerwacji (maks. 20 pozycji, automatyczne czyszczenie wygasłych terminów i powiązanie z właścicielem konta) | `localStorage`: `kursingo_cart_v1`, `kursingo_cart_owner_v1` |
| `lib/useFavorites.ts` | Współdzielony cache ulubionych `activity_ids` z optymistycznym przełączaniem serduszka | pamięć klienta + `/api/v1/favorites/*` |
| `lib/chatStream.ts` | Współdzielony singleton `EventSource('/api/v1/chat/events')` (1 połączenie SSE na kartę przeglądarki + fallback polling co 60 s) zasilający `ChatBadge` i `/wiadomosci` | pamięć klienta + SSE |

---

## 5. Warstwa danych i narzędzia (`web/src/lib/`)

| Plik | Rola |
| --- | --- |
| `api.ts` | Wrappery `getJson`, `postJson`, `putJson`, `deleteJson`, `deleteJsonWithBody`, `deleteVoid`, `uploadRawImage` oraz klasa `ApiError(status, code, message)` z obsługą `credentials: 'same-origin'` |
| `admin.ts` | Typowane funkcje wywołań wszystkich endpointów `/api/v1/admin/*` |
| `types.ts` | Pełne typy TypeScript odzwierciedlające kontrakty z `crates/shared` |
| `seo.ts` | `fetchApiServer` (wywołania z Server Components bezpośrednio do `API_ORIGIN`), `getSiteUrl`, pomocniki metadanych |
| `format.ts` | Formatowanie cen (`price_minor` → `PLN`), przedziałów wieku, jednostek cenowych i trybów prowadzenia |
| `validation.ts` | Walidacja formularzy po stronie klienta (spójna z limitami backendu) |
| `calendar.ts` | Generowanie pliku `.ics` i linku do Google Calendar dla terminu zajęć |
| `parallax.ts`, `useHomeParallax.ts` | Animacje paralaksy strony głównej z pełnym poszanowaniem `prefers-reduced-motion` |

---

## 6. Design system, typografia i style

- **Fonty (`next/font/google`):** `Inter` (`--font-inter`, tekst podstawowy) i `Plus Jakarta Sans` (`--font-jakarta`, nagłówki `font-display`).
- **Tokeny CSS (`web/src/app/globals.css`):** semantyczne zmienne kolorystyczne (`bg-canvas`, `bg-surface`, `bg-surface-subtle`, `text-ink`, `text-ink-secondary`, `text-ink-muted`, `border-line`, paleta `brand-*`, `danger-*`, `success-*`) automatycznie wspierające light i dark mode.
- **Komponenty bazowe (`web/src/components/design-system/`):** `Button`, `Card`, `Badge`, `Modal`, `Layout` (`Container`, sekcje) oraz lekkie ikony SVG (`icons.tsx` — zero zewnętrznej paczki ikon).
- **Lokalne zasoby graficzne:** statyczne zdjęcia poglądowe w `web/public/images/activity-*.jpg` i zestaw ikon aplikacji (`web/public/favicon.ico`, `icon-32.png`, `icon-48.png`, `icon-192.png`, `icon-512.png`, `apple-icon.png`) wyrenderowany z logo `web/public/icon.svg` na ciemnym tle `#0d0c15` (ten sam znak używany jest jako komponent `BrandMark` w `Navbar`, `Footer` i `AuthShell`).

---

## 7. Zmienne środowiskowe frontendu

| Zmienna | Domyślna | Opis |
| --- | --- | --- |
| `WEB_PORT` | `3000` | Port serwera Next.js używany przez `scripts/dev.mjs` |
| `API_ORIGIN` | `http://127.0.0.1:8080` | Adres backendu Rust używany w runtime przez `lib/proxy.ts` i `lib/seo.ts` |
| `NEXT_PUBLIC_SITE_URL` | `http://127.0.0.1:3000` | Kanoniczny URL witryny dla OpenGraph, `sitemap.ts` i `robots.ts` |
| `TRUSTED_PROXY_HOPS` | `0` | Włącza zaufane przekazywanie `X-Forwarded-*` w `lib/proxy.ts` za zewnętrznym reverse proxy |
