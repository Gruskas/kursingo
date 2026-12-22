set windows-shell := ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command"]

# Uruchomienie aplikacji (domyslne)
start:
    ./start.ps1

# Wymuszenie przebudowy CSS, WASM i serwera przed startem
build:
    ./start.ps1 -Build

# Uruchomienie bez bazy danych (tryb dev)
nodb:
    ./start.ps1 -NoDb

# Uruchomienie samego PostgreSQL przez Docker Compose
db:
    docker compose -f infra/docker-compose.yml up -d --wait

# Uruchomienie testow workspace
test:
    cargo test --workspace
