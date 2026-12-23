set windows-shell := ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command"]

# Uruchomienie calosci: API (Rust) + strona (Next.js)
start:
    ./start.ps1

# Uruchomienie tylko API (Rust/Axum + baza danych)
api:
    ./start-api.ps1

# Uruchomienie tylko strony (Next.js)
web:
    ./start-web.ps1

# Wymuszenie przebudowy serwera i zaleznosci frontendu przed startem
build:
    ./start.ps1 -Build

# Uruchomienie z PostgreSQL w Docker Compose
docker:
    ./start.ps1 -Docker

# Uruchomienie samego PostgreSQL przez Docker Compose
db:
    docker compose -f infra/docker-compose.yml up -d --wait

# Inicjalizacja realistycznych danych testowych (organizatorzy, zajecia, zapisy, czaty)
seed:
    ./scripts/init-demo-data.ps1

# Wyczyszczenie wszystkich danych z bazy (z zachowaniem kategorii i migracji)
reset-db:
    ./scripts/reset-db.ps1

# Build produkcyjny: serwer (bez feature embedded-db) + Next.js
prod-build:
    cargo build --release --package kurs-server
    Set-Location web; npm run build

# Testy workspace + lint/typecheck frontendu
test:
    cargo test --workspace
    Set-Location web; npm run lint; npx tsc --noEmit
