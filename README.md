# Kurs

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

### Co robi `.\start.ps1`?

1. Tworzy plik `.env` na podstawie `.env.example` (jeśli jeszcze nie istnieje).
2. Jeśli Docker Desktop jest uruchomiony i nie masz własnego `DATABASE_URL`, uruchamia PostgreSQL z `infra/docker-compose.yml`, włącza automatyczne migracje (`DB_AUTO_MIGRATE=true`) i zasiewa dane demo (`DB_SEED_DEMO=true`).
3. Jeśli Docker nie działa i brak `DATABASE_URL`, uruchamia serwer w trybie `in-memory dev` (działają rejestracja, logowanie z Argon2id i cookies `HttpOnly`, wyszukiwarka oraz API `/api/v1/*` na danych demo w pamięci).
4. Buduje brakujące artefakty (zasoby z `public/`, Tailwind CSS, WASM przez `wasm-bindgen`, `kurs-server`). Gdy są już zbudowane, startuje od razu.
5. Uruchamia serwer (`Ctrl+C` zatrzymuje).

## Dodatkowe opcje

```powershell
.\start.ps1 -Build   # przebuduj CSS, WASM i serwer przed uruchomieniem
.\start.ps1 -NoDb    # uruchom bez bazy danych (nawet jeśli Docker działa)
```

Odpowiedniki dla `just`: `just build`, `just nodb`, `just db`, `just test`.

## Wymagania

- **Rust** (zgodnie z `Cargo.toml`: `rust-version = 1.88+`) oraz target `wasm32-unknown-unknown`
- **`wasm-bindgen-cli`** (wersja zgodna z `Cargo.lock`, obecnie `0.2.130`)
- **Docker Desktop** *(opcjonalnie)* — do lokalnej bazy PostgreSQL (`infra/docker-compose.yml`)
- **Node.js (`npx`)** lub **`tailwindcss`** *(opcjonalnie)* — potrzebne tylko przy przebudowie `style/tailwind.css`

## Przydatne adresy

- `/` — strona główna
- `/logowanie` — logowanie
- `/rejestracja` — rejestracja
- `/health` — status serwera (liveness)
- `/health/ready` — gotowość serwera i bazy (readiness)
- `/api/v1/categories` — lista kategorii *(wymaga bazy)*
- `/api/v1/activities` — lista zajęć *(wymaga bazy)*
- `/api/v1/activities/{slug}` — szczegóły zajęć *(wymaga bazy)*

## Struktura projektu

- `crates/server` — serwer HTTP (Axum, SSR Leptos, API, autoryzacja, SQLx)
- `crates/web` — frontend (komponenty Leptos, WASM)
- `crates/shared` — współdzielone typy i walidacja
- `migrations/` — migracje SQLx dla PostgreSQL
- `infra/docker-compose.yml` — lokalna baza PostgreSQL 17
- `style/tailwind.css` — style Tailwind CSS v4
- `public/` — zasoby statyczne (obrazy, favicon)

## Zmienne środowiskowe (`.env`)

Najważniejsze ustawienia:

- `APP_ENV` — `dev` | `staging` | `prod` (domyślnie `dev`)
- `DATABASE_URL` — połączenie do PostgreSQL (opcjonalne w `dev`)
- `DB_AUTO_MIGRATE` — automatyczne uruchamianie migracji przy starcie
- `DB_SEED_DEMO` — dane demo w środowisku `dev`
- `RUST_LOG` — poziom logowania
- `LEPTOS_SITE_ADDR` — adres nasłuchiwania (domyślnie `127.0.0.1:3000`)

Domyślne dane lokalnej bazy z `infra/docker-compose.yml`:
`postgres://kurs:kurs_dev_password@127.0.0.1:5432/kurs_dev`
