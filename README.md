# Kursingo

Marketplace zajęć, kursów i warsztatów: czyste REST API w Rust (Axum 0.8 + SQLx + PostgreSQL) oraz frontend w Next.js 16 (App Router, React 19, TypeScript, Tailwind CSS v4) z pełną dwujęzycznością **PL / EN**.

## Dokumentacja

- [docs/api.md](docs/api.md) — pełna referencja REST API, autoryzacji, rate-limitów, kodów błędów i panelu administratora.
- [docs/web.md](docs/web.md) — architektura frontendu Next.js, proxy BFF, mapa tras, providery, SSE i design system.

## Architektura

- `crates/server` — API HTTP (Axum): sesje `kursingo_session`, katalog (z tłumaczeniami `activity_translations` i wyszukiwaniem po języku), rezerwacje i koszyk, czat SSE, panel organizatora, panel administratora, uploady `/uploads/*`.
- `crates/shared` — współdzielone DTO, walidacja i formatowanie.
- `web/` — Next.js (App Router). W trybie deweloperskim i produkcyjnym proxuje `/api/*`, `/uploads/*` i `/health*` do API (`API_ORIGIN`), dzięki czemu przeglądarka zawsze rozmawia z jednym originem i ciasteczko sesji działa bez CORS. Obsługuje motyw jasny/ciemny, płynne przełączanie języka **PL / EN** (wraz z tłumaczeniem dni tygodnia w harmonogramach) oraz dwujęzyczne oferty w panelu organizatora.

Domyślnie API nasłuchuje na `http://127.0.0.1:8080`, a UI na `http://127.0.0.1:3000`.

## Szybki start (Windows / Linux / macOS)

Zalecane przez [`just`](https://github.com/casey/just) (działa tak samo na Windows i Linux):

```sh
# Lista wszystkich poleceń
just

# Tryb dev (cargo debug + next dev)
just dev           # całość: API (Rust :8080) + strona (Next.js :3000)
just api           # tylko API (Rust/Axum :8080 + baza)
just web           # tylko strona (Next.js :3000 -> API_ORIGIN)

# Tryb release (cargo --release + next build & next start)
just release       # całość w trybie release
just release-api   # tylko API w trybie release
just release-web   # tylko strona w trybie release
```

Bez `just` możesz wywołać launcher bezpośrednio:

```sh
node scripts/dev.mjs
node scripts/dev.mjs --api-only
node scripts/dev.mjs --web-only
node scripts/dev.mjs --release
node scripts/dev.mjs --release --api-only
node scripts/dev.mjs --release --web-only
```

Launcher (`scripts/dev.mjs`):

1. Tworzy `.env` na podstawie `.env.example` (jeśli nie istnieje).
2. Wybiera bazę: `DATABASE_URL` > `--docker` > `--in-memory` > lokalny PostgreSQL 17 w `.data/`.
3. Instaluje zależności frontendu (`npm ci`/`npm install`) i buduje `kursingo-server` (`target/debug` domyślnie lub `target/release` z flagą `--release`; feature `embedded-db`, gdy używana jest lokalna baza).
4. W trybie `--release` dodatkowo wykonuje `next build` (chyba że podano `--no-build` i build już istnieje) oraz uruchamia `next start` zamiast `next dev`.
5. Uruchamia API na `:8080`, czeka na `/health`, następnie uruchamia frontend na `:3000` (albo tylko wybrany komponent przez `--api-only` / `--web-only`).
6. `Ctrl+C` zatrzymuje Next.js, `kursingo-server` oraz lokalny PostgreSQL (porty zwolnione).

## Opcje i zadania `just`

```sh
just build                        # przebuduj serwer i zależności frontendu przed startem
just release --no-build           # uruchom release bez ponownego cargo/next build (jeśli build istnieje)
just release --docker             # release z PostgreSQL w Dockerze
just docker                       # dev z PostgreSQL z infra/docker-compose.yml
just in-memory                    # jawny tryb in-memory bez PostgreSQL (tylko testy dev)
just db                           # sam PostgreSQL przez Docker Compose
just api --docker                 # tylko API (dev) z PostgreSQL w Dockerze
just api --release                # tylko API w trybie release (równoważne just release-api)
just web --build                  # tylko strona z odświeżeniem zależności npm
just seed                         # inicjalizacja danych testowych przez działające API
just reset-db                     # wyczyszczenie danych z bazy (zachowuje kategorie i migracje)
just reset-db --force --seed      # wyczyszczenie bez pytania + ponowny seed
just grant-admin ops@example.com  # nadanie roli administratora istniejącemu kontu
just revoke-admin ops@example.com # odebranie roli administratora
just prod-build                   # build produkcyjny (Rust --release bez embedded-db + Next.js)
just test                         # cargo test + eslint + tsc --noEmit
```

## Wymagania

- Rust `1.88+`
- Node.js `22+` + npm
- `just` (zalecane, wieloplatformowe)
- Docker Desktop / Docker Engine (opcjonalnie, dla `just docker` / `just db`)

## Lokalna baza dev (bez Dockera)

Stan lokalnego PostgreSQL żyje w `<projekt>/.data/`:

- `.data/postgres/` — trwały klaster (`PGDATA`)
- `.data/pg-cache/` — pobrane binarki PostgreSQL
- `.data/uploads/` — przesłane pliki w trybie dev
- `.data/tmp/` — pliki tymczasowe procesu bazy

Domyślny port: `127.0.0.1:5439` (`EMBEDDED_PG_PORT`). Pełny reset klastra: usuń katalog `.data/postgres`.

## Produkcja / Docker

- Feature `embedded-db` jest opcjonalny; `cargo build --release --package kursingo-server` go nie wciąga.
- Lokalny test w trybie release (z automatyczną bazą lub `--docker`): `just release`, `just release-api`, `just release-web`.
- W `staging`/`prod` wymagany jest zewnętrzny PostgreSQL (`DATABASE_URL`).
- Czysty build produkcyjny: `just prod-build` (`cargo build --release` + `npm --prefix web run build`).
- Start UI produkcyjnie: `npm --prefix web run start` (po buildzie), z ustawionym `API_ORIGIN`.

## Adresy

- `/` — strona główna (paralaksa, dark mode, PL / EN)
- `/szukaj` — wyszukiwarka (filtry w URL, geolokalizacja, sortowanie, paginacja)
- `/zajecia/{slug}` — szczegóły zajęć, opinie i rezerwacja
- `/organizator/{slug}` — publiczny profil organizatora
- `/dla-organizatorow` — strona dla nowych organizatorów
- `/koszyk` — koszyk rezerwacji i checkout
- `/logowanie`, `/rejestracja` — sesja
- `/konto` — rezerwacje, ulubione, uczestnicy, profil, przełącznik trybu
- `/wiadomosci` — czat (grupy, ogólny, prywatny 1:1)
- `/organizer` — panel organizatora (w tym dwujęzyczne oferty PL / EN)
- `/admin` — panel administratora
- `/health`, `/health/ready` — status API
- `/api/v1/*` — REST API
- `/uploads/*` — przesłane obrazy

## Struktura

- `crates/server` — Axum REST API, autoryzacja, SQLx, opcjonalny `embedded-db`
- `crates/shared` — DTO, walidacja, formatowanie
- `web/` — Next.js App Router (`web/src/app`, `web/src/components`, `web/src/lib`, `web/src/providers`)
- `migrations/` — migracje SQLx
- `docs/` — dokumentacja API (`docs/api.md`) i frontendu (`docs/web.md`)
- `infra/docker-compose.yml` — PostgreSQL 17 w Dockerze
- `scripts/dev.mjs` — wieloplatformowy launcher dev/release (Windows / Linux / macOS)
- `scripts/seed-db.mjs` + `scripts/seed-catalog.json` — idempotentna inicjalizacja danych testowych
- `scripts/reset-db.mjs` — czyszczenie bazy z zachowaniem kategorii i migracji
- `scripts/grant-admin.mjs` — nadawanie i odbieranie roli administratora
- `scripts/lib/env.mjs` — wspólne funkcje konfiguracji `.env` i `psql`
- `justfile` — wieloplatformowe skróty zadań (Windows + Linux/macOS)

## Zmienne środowiskowe

- `API_HOST`, `API_PORT` — adres API (domyślnie `127.0.0.1:8080`)
- `WEB_PORT`, `API_ORIGIN` — port UI i adres API dla proxy Next.js
- `CORS_ALLOWED_ORIGINS` — opcjonalna lista originów (gdy frontend rozmawia z API cross-origin)
- `APP_ENV` — `dev` | `staging` | `prod`
- `DATABASE_URL` — połączenie do PostgreSQL
- `EMBEDDED_PG_PORT` — port lokalnego PostgreSQL (domyślnie `5439`)
- `DB_AUTO_MIGRATE`, `DB_SEED_DEMO`, `ALLOW_IN_MEMORY_DB`
- `RUST_LOG`

Docker Compose: `postgres://kursingo:kursingo_dev_password@127.0.0.1:5432/kursingo_dev`
