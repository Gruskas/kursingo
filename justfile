set shell := ["sh", "-eu", "-c"]
set windows-shell := ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command"]

@_default:
    just --list --unsorted

# Uruchomienie calosci w trybie dev: API (Rust) + strona (Next.js)
dev *args:
    node scripts/dev.mjs {{args}}

# Uruchomienie tylko API (Rust/Axum + baza danych)
api *args:
    node scripts/dev.mjs --api-only {{args}}

# Uruchomienie tylko strony (Next.js)
web *args:
    node scripts/dev.mjs --web-only {{args}}

# Uruchomienie calosci w trybie release (cargo --release + next build & next start)
release *args:
    node scripts/dev.mjs --release {{args}}

# Uruchomienie tylko API w trybie release (Rust/Axum --release)
release-api *args:
    node scripts/dev.mjs --release --api-only {{args}}

# Uruchomienie tylko strony w trybie release (next build & next start)
release-web *args:
    node scripts/dev.mjs --release --web-only {{args}}

# Wymuszenie przebudowy serwera i zaleznosci frontendu przed startem
build:
    node scripts/dev.mjs --build

# Uruchomienie z PostgreSQL w Docker Compose
docker:
    node scripts/dev.mjs --docker

# Uruchomienie z ulotna baza in-memory (tylko testy dev)
in-memory:
    node scripts/dev.mjs --in-memory

# Uruchomienie samego PostgreSQL przez Docker Compose
db:
    docker compose -f infra/docker-compose.yml up -d --wait

# Inicjalizacja realistycznych danych testowych (organizatorzy, zajecia, zapisy, czaty)
seed *args:
    node scripts/seed-db.mjs {{args}}

# Wyczyszczenie wszystkich danych z bazy (z zachowaniem kategorii i migracji)
reset-db *args:
    node scripts/reset-db.mjs {{args}}

# Nadanie roli administratora istniejacemu kontu (uzycie: just grant-admin ops@example.com)
grant-admin email *args:
    node scripts/grant-admin.mjs --email "{{email}}" {{args}}

# Odebranie roli administratora istniejacemu kontu (uzycie: just revoke-admin ops@example.com)
revoke-admin email *args:
    node scripts/grant-admin.mjs --email "{{email}}" --revoke {{args}}

# Build produkcyjny: serwer (bez feature embedded-db) + Next.js
prod-build:
    cargo build --release --package kursingo-server
    npm --prefix web run build

# Testy workspace + lint/typecheck frontendu
test:
    cargo test --workspace
    npm --prefix web run lint
    npm --prefix web run typecheck
