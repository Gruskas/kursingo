param(
    [switch]$Build,
    [switch]$NoDb
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

function Read-DotEnvValue {
    param(
        [string]$Path,
        [string]$Key
    )
    if (-not (Test-Path $Path)) {
        return $null
    }
    foreach ($line in Get-Content $Path) {
        $trimmed = $line.Trim()
        if ($trimmed -eq "" -or $trimmed.StartsWith("#")) {
            continue
        }
        $eqIndex = $trimmed.IndexOf("=")
        if ($eqIndex -lt 1) {
            continue
        }
        $name = $trimmed.Substring(0, $eqIndex).Trim()
        if ($name -ne $Key) {
            continue
        }
        $value = $trimmed.Substring($eqIndex + 1).Trim()
        if (($value.StartsWith('"') -and $value.EndsWith('"')) -or ($value.StartsWith("'") -and $value.EndsWith("'"))) {
            $value = $value.Substring(1, $value.Length - 2)
        }
        return $value
    }
    return $null
}

function Test-DockerReady {
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
        return $false
    }
    $prev = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        $null = & docker info --format "{{.ServerVersion}}" 2>$null
        return ($LASTEXITCODE -eq 0)
    } finally {
        $ErrorActionPreference = $prev
    }
}

function Assert-LastExit {
    param([string]$Step)
    if ($LASTEXITCODE -ne 0) {
        throw "$Step zakonczone bledem (kod wyjscia: $LASTEXITCODE)."
    }
}

# 1. Create .env from .env.example on first run.
$envFile = Join-Path $PSScriptRoot ".env"
$envExample = Join-Path $PSScriptRoot ".env.example"
if (-not (Test-Path $envFile) -and (Test-Path $envExample)) {
    Copy-Item $envExample $envFile
    Write-Host "[kurs] Utworzono .env na podstawie .env.example" -ForegroundColor Cyan
}

# 2. Optionally start PostgreSQL via Docker Compose in dev.
$dbMode = "in-memory dev (Argon2id + dane demo, bez PostgreSQL)"
if ($NoDb) {
    $env:DATABASE_URL = ""
    Write-Host "[kurs] Flaga -NoDb: uruchamianie z lokalnym magazynem in-memory dev." -ForegroundColor Yellow
} else {
    $configuredDbUrl = $env:DATABASE_URL
    if ([string]::IsNullOrWhiteSpace($configuredDbUrl)) {
        $configuredDbUrl = Read-DotEnvValue -Path $envFile -Key "DATABASE_URL"
    }

    if (-not [string]::IsNullOrWhiteSpace($configuredDbUrl)) {
        $dbMode = "PostgreSQL (z .env / srodowiska)"
        if (($configuredDbUrl -match "127\.0\.0\.1:5432|localhost:5432") -and (Test-DockerReady)) {
            Write-Host "[kurs] Sprawdzanie kontenera PostgreSQL..." -ForegroundColor Cyan
            & docker compose -f "infra/docker-compose.yml" up -d --wait
            Assert-LastExit "docker compose up"
        }
    } elseif (Test-DockerReady) {
        Write-Host "[kurs] Uruchamianie PostgreSQL przez Docker Compose..." -ForegroundColor Cyan
        & docker compose -f "infra/docker-compose.yml" up -d --wait
        Assert-LastExit "docker compose up"

        $env:DATABASE_URL = "postgres://kurs:kurs_dev_password@127.0.0.1:5432/kurs_dev"
        $env:DB_AUTO_MIGRATE = "true"
        $env:DB_SEED_DEMO = "true"
        $dbMode = "PostgreSQL (Docker Compose, auto-migrate + demo seed)"
    } else {
        Write-Host "[kurs] Docker nie dziala i brak DATABASE_URL - uruchamiam w trybie in-memory dev." -ForegroundColor Yellow
    }
}

# Ensure Leptos hydration always finds /pkg/kurs.js and /pkg/kurs_bg.wasm.
if ([string]::IsNullOrWhiteSpace($env:LEPTOS_OUTPUT_NAME)) {
    $env:LEPTOS_OUTPUT_NAME = "kurs"
}

# 3. Check required artifacts and build only when missing or -Build is passed.
$siteDir = Join-Path $PSScriptRoot "target\site"
$pkgDir = Join-Path $siteDir "pkg"
$serverExe = Join-Path $PSScriptRoot "target\debug\kurs-server.exe"
$cssFile = Join-Path $pkgDir "kurs.css"
$jsFile = Join-Path $pkgDir "kurs.js"
$wasmFile = Join-Path $pkgDir "kurs.wasm"
$faviconFile = Join-Path $siteDir "favicon.svg"
$imagesDir = Join-Path $siteDir "images"

$needAssets = $Build -or (-not (Test-Path $faviconFile)) -or (-not (Test-Path $imagesDir))
$needCss = $Build -or (-not (Test-Path $cssFile))
$needWasm = $Build -or (-not (Test-Path $jsFile)) -or (-not (Test-Path $wasmFile))
$needServer = $Build -or (-not (Test-Path $serverExe))

if ($needAssets -or $needCss -or $needWasm) {
    New-Item -ItemType Directory -Force -Path $pkgDir | Out-Null
}

if ($needAssets) {
    Write-Host "[kurs] Kopiowanie zasobow statycznych z public/..." -ForegroundColor Cyan
    Copy-Item -Path (Join-Path $PSScriptRoot "public\*") -Destination $siteDir -Recurse -Force
}

if ($needCss) {
    Write-Host "[kurs] Kompilacja Tailwind CSS..." -ForegroundColor Cyan
    if (Get-Command tailwindcss -ErrorAction SilentlyContinue) {
        & tailwindcss -i "style/tailwind.css" -o $cssFile
        Assert-LastExit "tailwindcss"
    } elseif (Get-Command npx -ErrorAction SilentlyContinue) {
        $prevNodePath = $env:NODE_PATH
        try {
            $twCache = Get-ChildItem "$env:LOCALAPPDATA\npm-cache\_npx" -Filter "tailwindcss" -Directory -Recurse -Depth 3 -ErrorAction SilentlyContinue |
                Select-Object -First 1
            if ($twCache) {
                $env:NODE_PATH = $twCache.Parent.FullName
            }
            & npx --yes --package tailwindcss --package "@tailwindcss/cli" tailwindcss -i "style/tailwind.css" -o $cssFile
            Assert-LastExit "npx @tailwindcss/cli"
        } finally {
            $env:NODE_PATH = $prevNodePath
        }
    } else {
        throw "Nie znaleziono tailwindcss ani npx. Zainstaluj Node.js lub Tailwind CLI."
    }
}

if ($needWasm) {
    if (-not (Get-Command wasm-bindgen -ErrorAction SilentlyContinue)) {
        throw "Nie znaleziono wasm-bindgen. Zainstaluj: cargo install wasm-bindgen-cli --version 0.2.130"
    }
    Write-Host "[kurs] Budowanie frontendu WASM (kurs-web)..." -ForegroundColor Cyan
    & cargo build --package kurs-web --target wasm32-unknown-unknown --no-default-features --features hydrate --target-dir "target/front"
    Assert-LastExit "cargo build kurs-web (wasm)"

    Write-Host "[kurs] Generowanie bindingow wasm-bindgen..." -ForegroundColor Cyan
    & wasm-bindgen --target web --no-typescript --out-dir $pkgDir --out-name kurs "target/front/wasm32-unknown-unknown/debug/kurs_web.wasm"
    Assert-LastExit "wasm-bindgen"

    Copy-Item -Path (Join-Path $pkgDir "kurs_bg.wasm") -Destination $wasmFile -Force
}

if ($needServer) {
    Write-Host "[kurs] Budowanie serwera (kurs-server)..." -ForegroundColor Cyan
    & cargo build --package kurs-server
    Assert-LastExit "cargo build kurs-server"
}

# 4. Run the server.
$addr = if (-not [string]::IsNullOrWhiteSpace($env:LEPTOS_SITE_ADDR)) {
    $env:LEPTOS_SITE_ADDR
} else {
    "127.0.0.1:3000"
}

Write-Host ""
Write-Host "[kurs] Serwer startuje: http://$addr" -ForegroundColor Green
Write-Host "[kurs] Tryb bazy:       $dbMode" -ForegroundColor Green
Write-Host "[kurs] Zatrzymanie:     Ctrl+C" -ForegroundColor DarkGray
Write-Host ""

& $serverExe
