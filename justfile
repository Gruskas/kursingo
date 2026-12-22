set windows-shell := ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command"]

# Uruchomienie aplikacji (lokalny PostgreSQL 17 w .data/ lub DATABASE_URL z .env)
start:
    ./start.ps1

# Wymuszenie przebudowy CSS, WASM i serwera przed startem
build:
    ./start.ps1 -Build

# Uruchomienie z PostgreSQL w Docker Compose
docker:
    ./start.ps1 -Docker

# Uruchomienie samego PostgreSQL przez Docker Compose
db:
    docker compose -f infra/docker-compose.yml up -d --wait

# Build produkcyjny serwera (bez feature embedded-db)
prod-build:
    cargo build --release --package kurs-server

# Uruchomienie testow workspace
test:
    cargo test --workspace
