# Kursingo

Marketplace zajęć, kursów i warsztatów: czyste REST API w Rust (Axum 0.8 + SQLx + PostgreSQL) oraz frontend w Next.js 16 (App Router, React 19, TypeScript, Tailwind CSS v4).

## Architektura

- `crates/server` — API HTTP (Axum): sesje `kurs_session`, katalog, rezerwacje, czat, panel organizatora, uploady `/uploads/*`.
- `crates/shared` — współdzielone DTO, walidacja i formatowanie.
- `web/` — Next.js (App Router). W trybie deweloperskim i produkcyjnym proxuje `/api/*`, `/uploads/*` i `/health*` do API (`API_ORIGIN`), dzięki czemu przeglądarka zawsze rozmawia z jednym originem i ciasteczko sesji działa bez CORS.

Domyślnie API nasłuchuje na `http://127.0.0.1:8080`, a UI na `http://127.0.0.1:3000`.

## Szybki start

```powershell
.\start.ps1      # całość: API (Rust :8080) + strona (Next.js :3000)
.\start-api.ps1  # tylko API (Rust/Axum :8080 + baza, bez Node/Next.js)
.\start-web.ps1  # tylko strona (Next.js :3000 -> API_ORIGIN, bez Rust/bazy)
```

Launcher:

1. Tworzy `.env` na podstawie `.env.example` (jeśli nie istnieje).
2. Wybiera bazę: `DATABASE_URL` > `-Docker` > `-InMemory` > lokalny PostgreSQL 17 w `.data/`.
3. Instaluje zależności frontendu (`npm ci`/`npm install`) i buduje `kurs-server` (feature `embedded-db`, gdy używana jest lokalna baza).
4. Uruchamia API na `:8080`, czeka na `/health`, następnie uruchamia `npm run dev` na `:3000` (albo tylko wybrany komponent przez `start-api.ps1` / `start-web.ps1`).
5. `Ctrl+C` zatrzymuje Next.js, `kurs-server` oraz lokalny PostgreSQL (porty zwolnione).

Jeśli masz `just`: `just` (całość), `just api` (tylko API), `just web` (tylko strona), `just build`, `just docker`, `just db`, `just prod-build`, `just test`.

## Opcje

```powershell
.\start.ps1 -Build     # przebuduj serwer i zależności frontendu przed startem
.\start.ps1 -Docker    # PostgreSQL z infra/docker-compose.yml
.\start.ps1 -InMemory  # jawny tryb in-memory bez PostgreSQL (tylko testy dev)
.\start-api.ps1 -Docker   # tylko API z PostgreSQL w Dockerze
.\start-web.ps1 -Build    # tylko strona z odświeżeniem zależności npm
```

## Wymagania

- Rust `1.88+`
- Node.js `22+` + npm
- Docker Desktop (opcjonalnie, dla `-Docker`)

## Lokalna baza dev (bez Dockera)

Stan lokalnego PostgreSQL żyje w `<projekt>/.data/`:

- `.data/postgres/` — trwały klaster (`PGDATA`)
- `.data/pg-cache/` — pobrane binarki PostgreSQL
- `.data/tmp/` — pliki tymczasowe procesu bazy

Domyślny port: `127.0.0.1:5439` (`EMBEDDED_PG_PORT`). Reset:

```powershell
Remove-Item -Recurse -Force .\.data\postgres
```

## Produkcja / Docker

- Feature `embedded-db` jest opcjonalny; `cargo build --release --package kurs-server` go nie wciąga.
- W `staging`/`prod` wymagany jest zewnętrzny PostgreSQL (`DATABASE_URL`).
- Build produkcyjny: `just prod-build` (`cargo build --release` + `cd web && npm run build`).
- Start UI produkcyjnie: `cd web && npm run start` (po `npm run build`), z ustawionym `API_ORIGIN`.

## Adresy

- `/` — strona główna (paralaksa, dark mode)
- `/szukaj` — wyszukiwarka (filtry w URL, sortowanie, paginacja)
- `/zajecia/{slug}` — szczegóły zajęć i rezerwacja
- `/logowanie`, `/rejestracja` — sesja
- `/konto` — rezerwacje, uczestnicy, profil, przełącznik trybu
- `/wiadomosci` — czat (grupy, ogólny, prywatny 1:1)
- `/organizer` — panel organizatora
- `/health`, `/health/ready` — status API
- `/api/v1/*` — REST API
- `/uploads/*` — przesłane obrazy

## Struktura

- `crates/server` — Axum REST API, autoryzacja, SQLx, opcjonalny `embedded-db`
- `crates/shared` — DTO, walidacja, formatowanie
- `web/` — Next.js App Router (`web/src/app`, `web/src/components`, `web/src/lib`, `web/src/providers`)
- `migrations/` — migracje SQLx
- `scripts/init-demo-data.ps1` — idempotentna inicjalizacja realistycznych danych testowych (konta organizatorów, zajęcia, grupy, terminy, konta klientów, zapisy i czaty; uruchom po starcie API: `.\scripts\init-demo-data.ps1` lub `just seed`)
- `scripts/reset-db.ps1` — czyszczenie danych z bazy PostgreSQL z zachowaniem kategorii i migracji (`.\scripts\reset-db.ps1`, opcjonalnie `-Force`, `-ClearUploads`, `-Seed` lub `just reset-db`)
- `infra/docker-compose.yml` — PostgreSQL 17 w Dockerze
- `start.ps1`, `start-api.ps1`, `start-web.ps1` — launchery dev (całość / tylko API / tylko strona)
- `justfile` — skróty zadań

## Zmienne środowiskowe

- `API_HOST`, `API_PORT` — adres API (domyślnie `127.0.0.1:8080`)
- `WEB_PORT`, `API_ORIGIN` — port UI i adres API dla proxy Next.js
- `CORS_ALLOWED_ORIGINS` — opcjonalna lista originów (gdy frontend rozmawia z API cross-origin)
- `APP_ENV` — `dev` | `staging` | `prod`
- `DATABASE_URL` — połączenie do PostgreSQL
- `EMBEDDED_PG_PORT` — port lokalnego PostgreSQL (domyślnie `5439`)
- `DB_AUTO_MIGRATE`, `DB_SEED_DEMO`, `ALLOW_IN_MEMORY_DB`
- `RUST_LOG`

Docker Compose: `postgres://kurs:kurs_dev_password@127.0.0.1:5432/kurs_dev`
