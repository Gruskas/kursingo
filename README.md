# Kursingo

Marketplace zajęć, kursów i warsztatów zbudowany w Rust (Leptos 0.8 + Axum 0.8 + PostgreSQL/SQLx + Tailwind CSS v4).

## Szybki start (jedna komenda)

W PowerShell w katalogu głównym projektu uruchom:

```powershell
.\start.ps1
```

Jeśli masz zainstalowane `just`, możesz też użyć po prostu:

```powershell
just
```

Aplikacja będzie dostępna pod adresem **http://127.0.0.1:3000**.

Świeży klon nie wymaga ręcznej konfiguracji: `start.ps1` sam doda target `wasm32-unknown-unknown`, zainstaluje `wasm-bindgen-cli` w wersji z `Cargo.lock` (gdy go brak lub wersja się różni), zbuduje brakujące artefakty i przy pierwszym starcie pobierze lokalny PostgreSQL 17. Pierwsze uruchomienie trwa kilka minut, kolejne startują od razu.

### Co robi `.\start.ps1`?

1. Tworzy plik `.env` na podstawie `.env.example` (jeśli jeszcze nie istnieje).
2. Jeśli `DATABASE_URL` jest ustawione w `.env` lub środowisku — łączy się bezpośrednio z tą bazą PostgreSQL (nie uruchamia lokalnej bazy).
3. Jeśli w trybie `dev` brak `DATABASE_URL` — uruchamia **prawdziwy, trwały lokalny PostgreSQL 17** odizolowany w katalogu `.data/` (bez Dockera), automatycznie aplikuje migracje SQLx i zasiewa dane demo.
4. Buduje brakujące artefakty (zasoby z `public/`, Tailwind CSS, WASM przez `wasm-bindgen`, `kurs-server`).
5. Uruchamia serwer (`Ctrl+C` zatrzymuje gracefully zarówno HTTP, jak i lokalny proces PostgreSQL).

## Lokalna baza danych dev (bez Dockera)

Cały stan, cache binarek i pliki tymczasowe lokalnego PostgreSQL 17 żyją wyłącznie w katalogu `<projekt>/.data/` (zignorowanym przez `.gitignore` — nic nie trafia do `%LOCALAPPDATA%`, `%USERPROFILE%` ani `%TEMP%`):

- `.data/postgres/` — trwały klaster bazy danych (`PGDATA`, dane przetrwają restart serwera)
- `.data/pg-cache/` — pobrane binarki PostgreSQL 17 (pobierane raz przy pierwszym starcie, potem używane lokalnie)
- `.data/tmp/` — plik `.pgpass` oraz pliki tymczasowe procesu bazy

Domyślny port lokalnej bazy to `127.0.0.1:5439` (zmienna `EMBEDDED_PG_PORT`). Jeśli port jest zajęty, serwer wypisze czytelny błąd zamiast uruchamiać się w trybie zastępczym.

### Reset lokalnej bazy dev

Zatrzymaj serwer (`Ctrl+C`) i usuń katalog danych:

```powershell
Remove-Item -Recurse -Force .\.data\postgres
```

Przy kolejnym uruchomieniu `.\start.ps1` baza utworzy się na czysto (binarki w `.data/pg-cache/` zostaną zachowane, więc start będzie szybki).

### Produkcja / Docker

- Feature `embedded-db` w `crates/server/Cargo.toml` jest **opcjonalny** (domyślnie wyłączony). Build produkcyjny (`cargo build --release --package kurs-server` lub `just prod-build`) **nie** wciąga `postgresql_embedded`.
- W `staging`/`prod` (oraz przy ustawionym `DATABASE_URL` w `dev`) aplikacja wymaga i używa zewnętrznego PostgreSQL (np. `.\start.ps1 -Docker` albo własny `DATABASE_URL`).
- Tryb `in-memory` jest domyślnie wyłączony i dostępny wyłącznie po jawnym ustawieniu `ALLOW_IN_MEMORY_DB=1` (lub `.\start.ps1 -InMemory`) w `dev` do szybkich testów.

## Dodatkowe opcje

```powershell
.\start.ps1 -Build     # przebuduj CSS, WASM i serwer przed uruchomieniem
.\start.ps1 -Docker    # uruchom z PostgreSQL z infra/docker-compose.yml
.\start.ps1 -InMemory  # jawny tryb in-memory bez PostgreSQL (tylko testy dev)
```

Odpowiedniki dla `just`: `just build`, `just docker`, `just db`, `just prod-build`, `just test`.

## Wymagania

- **Rust** (zgodnie z `Cargo.toml`: `rust-version = 1.88+`; dla opcjonalnego feature `embedded-db` zalecany aktualny stable). Launcher sam dodaje target `wasm32-unknown-unknown` i instaluje `wasm-bindgen-cli` w wersji z `Cargo.lock`.
- **Docker Desktop** *(opcjonalnie)* — jeśli wolisz uruchamiać PostgreSQL z `infra/docker-compose.yml`
- **Node.js (`npx`)** lub **`tailwindcss`** *(opcjonalnie)* — tylko do przebudowy stylów. Gotowy `public/pkg/kurs.css` jest w repo, więc aplikacja działa bez Node.js; `.\start.ps1 -Build` przebuduje CSS, gdy Node jest dostępny (w razie błędu wraca do wersji z repo).

## Przydatne adresy

- `/` — strona główna
- `/szukaj` — wyszukiwarka zajęć (filtry, sortowanie, paginacja)
- `/zajecia/{slug}` — szczegóły zajęć z rezerwacją miejsca
- `/logowanie` — logowanie
- `/rejestracja` — rejestracja
- `/konto` — panel uczestnika (rezerwacje, profile uczestników)
- `/organizer` — panel organizatora (profil, zajęcia, grupy, terminy, zapisy)
- `/health` — status serwera (liveness)
- `/health/ready` — gotowość serwera i bazy (readiness)
- `/api/v1/categories` — lista kategorii
- `/api/v1/activities` — lista zajęć (z filtrowaniem i paginacją)
- `/api/v1/activities/{slug}` — szczegóły zajęć
- `/api/v1/participants` — profile uczestników zalogowanego konta
- `/api/v1/bookings` — rezerwacje zalogowanego konta (`POST`, `GET`, anulowanie)
- `/api/v1/organizer/*` — profil, zajęcia, grupy, terminy i lista zapisów organizatora

## Struktura projektu

- `crates/server` — serwer HTTP (Axum, SSR Leptos, API, autoryzacja, SQLx, opcjonalny `embedded-db`)
- `crates/web` — frontend (komponenty Leptos, WASM)
- `crates/shared` — współdzielone typy i walidacja
- `migrations/` — migracje SQLx dla PostgreSQL
- `infra/docker-compose.yml` — lokalna baza PostgreSQL 17 w Dockerze
- `style/tailwind.css` — style Tailwind CSS v4
- `public/` — zasoby statyczne (obrazy, favicon)

## Zmienne środowiskowe (`.env`)

Najważniejsze ustawienia:

- `APP_ENV` — `dev` | `staging` | `prod` (domyślnie `dev`)
- `DATABASE_URL` — połączenie do PostgreSQL (w `dev` brak = lokalny embedded PostgreSQL w `.data/`; w `staging`/`prod` wymagane)
- `EMBEDDED_PG_PORT` — port lokalnego PostgreSQL w `dev` (domyślnie `5439`)
- `DB_AUTO_MIGRATE` — automatyczne migracje dla zewnętrznego `DATABASE_URL` (embedded dev migruje zawsze)
- `DB_SEED_DEMO` — dane demo w `dev` (dla embedded dev domyślnie włączone, gdy nie ustawiono)
- `ALLOW_IN_MEMORY_DB` — jawne włączenie trybu in-memory w `dev` (domyślnie `false`)
- `RUST_LOG` — poziom logowania
- `LEPTOS_SITE_ADDR` — adres nasłuchiwania (domyślnie `127.0.0.1:3000`)

Domyślne dane lokalnej bazy z `infra/docker-compose.yml`:
`postgres://kurs:kurs_dev_password@127.0.0.1:5432/kurs_dev`
