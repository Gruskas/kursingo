param(
    [switch]$Build,
    [switch]$Docker,
    [switch]$InMemory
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

function Get-PinnedWasmBindgenVersion {
    $lockPath = Join-Path $PSScriptRoot "Cargo.lock"
    if (-not (Test-Path $lockPath)) {
        return $null
    }
    $lock = Get-Content -Path $lockPath -Raw
    $match = [regex]::Match($lock, 'name = "wasm-bindgen"\s+version = "([0-9]+\.[0-9]+\.[0-9]+)"')
    if ($match.Success) {
        return $match.Groups[1].Value
    }
    return $null
}

function Ensure-WasmToolchain {
    $required = Get-PinnedWasmBindgenVersion
    if (-not $required) {
        throw "Nie mozna odczytac wersji wasm-bindgen z Cargo.lock."
    }

    if (Get-Command rustup -ErrorAction SilentlyContinue) {
        $installedTargets = & rustup target list --installed 2>$null
        if ($installedTargets -notcontains "wasm32-unknown-unknown") {
            Write-Host "[kurs] Dodawanie targetu wasm32-unknown-unknown (jednorazowo)..." -ForegroundColor Cyan
            & rustup target add wasm32-unknown-unknown
            Assert-LastExit "rustup target add wasm32-unknown-unknown"
        }
    } else {
        Write-Host "[kurs] Uwaga: rustup nie znaleziony - upewnij sie, ze target wasm32-unknown-unknown jest zainstalowany." -ForegroundColor Yellow
    }

    $current = $null
    if (Get-Command wasm-bindgen -ErrorAction SilentlyContinue) {
        $rawVersion = (& wasm-bindgen --version) -join " "
        if ($rawVersion -match '([0-9]+\.[0-9]+\.[0-9]+)') {
            $current = $Matches[1]
        }
    }

    if ($current -ne $required) {
        Write-Host "[kurs] Instalowanie wasm-bindgen-cli $required (jednorazowo, moze potrwac kilka minut)..." -ForegroundColor Cyan
        & cargo install wasm-bindgen-cli --version $required --locked --force
        Assert-LastExit "cargo install wasm-bindgen-cli $required"
        $cargoBin = Join-Path $env:USERPROFILE ".cargo\bin"
        if (Test-Path (Join-Path $cargoBin "wasm-bindgen.exe")) {
            $env:Path = "$cargoBin;$env:Path"
        }
    }

    if (-not (Get-Command wasm-bindgen -ErrorAction SilentlyContinue)) {
        throw "Nie znaleziono wasm-bindgen $required. Zainstaluj: cargo install wasm-bindgen-cli --version $required"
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

# 2. Resolve database mode (external DATABASE_URL > -Docker > -InMemory > persistent local PostgreSQL in .data/).
$useEmbeddedDb = $false
$embeddedPort = $env:EMBEDDED_PG_PORT
if ([string]::IsNullOrWhiteSpace($embeddedPort)) {
    $embeddedPort = Read-DotEnvValue -Path $envFile -Key "EMBEDDED_PG_PORT"
}
if ([string]::IsNullOrWhiteSpace($embeddedPort)) {
    $embeddedPort = "5439"
}

if ($InMemory) {
    $env:DATABASE_URL = ""
    $env:ALLOW_IN_MEMORY_DB = "1"
    $dbMode = "in-memory dev (jawna flaga -InMemory / ALLOW_IN_MEMORY_DB=1)"
} elseif ($Docker) {
    Write-Host "[kurs] Uruchamianie PostgreSQL przez Docker Compose..." -ForegroundColor Cyan
    & docker compose -f "infra/docker-compose.yml" up -d --wait
    Assert-LastExit "docker compose up"

    $env:DATABASE_URL = "postgres://kurs:kurs_dev_password@127.0.0.1:5432/kurs_dev"
    $env:DB_AUTO_MIGRATE = "true"
    $env:DB_SEED_DEMO = "true"
    $dbMode = "PostgreSQL (Docker Compose, 127.0.0.1:5432)"
} else {
    $configuredDbUrl = $env:DATABASE_URL
    if ([string]::IsNullOrWhiteSpace($configuredDbUrl)) {
        $configuredDbUrl = Read-DotEnvValue -Path $envFile -Key "DATABASE_URL"
    }

    if (-not [string]::IsNullOrWhiteSpace($configuredDbUrl)) {
        $dbMode = "PostgreSQL (z DATABASE_URL)"
    } else {
        $useEmbeddedDb = $true
        $dbMode = "lokalny PostgreSQL 17 (.data/postgres, 127.0.0.1:$embeddedPort)"
    }
}

# Ensure Leptos hydration always finds /pkg/kurs.js and /pkg/kurs_bg.wasm.
if ([string]::IsNullOrWhiteSpace($env:LEPTOS_OUTPUT_NAME)) {
    $env:LEPTOS_OUTPUT_NAME = "kurs"
}

# 3. Check required frontend artifacts and build only when missing or -Build is passed.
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

if ($needAssets -or $needCss -or $needWasm) {
    New-Item -ItemType Directory -Force -Path $pkgDir | Out-Null
}

if ($needAssets) {
    Write-Host "[kurs] Kopiowanie zasobow statycznych z public/..." -ForegroundColor Cyan
    Copy-Item -Path (Join-Path $PSScriptRoot "public\*") -Destination $siteDir -Recurse -Force
}

$cssFallback = Join-Path $PSScriptRoot "public\pkg\kurs.css"
$hasCssTool = (Get-Command tailwindcss -ErrorAction SilentlyContinue) -or (Get-Command npx -ErrorAction SilentlyContinue)

if ($needCss -and -not $hasCssTool -and (Test-Path $cssFallback)) {
    Write-Host "[kurs] Brak Node.js/Tailwind - uzywam wbudowanego stylu public/pkg/kurs.css." -ForegroundColor Yellow
    Copy-Item -Path $cssFallback -Destination $cssFile -Force
} elseif ($needCss) {
    Write-Host "[kurs] Kompilacja Tailwind CSS..." -ForegroundColor Cyan
    try {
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
    } catch {
        if (Test-Path $cssFallback) {
            Write-Host "[kurs] Nie udalo sie przebudowac CSS ($($_.Exception.Message)). Uzywam wbudowanego public/pkg/kurs.css." -ForegroundColor Yellow
            Copy-Item -Path $cssFallback -Destination $cssFile -Force
        } else {
            throw
        }
    }
}

if ($needWasm) {
    Ensure-WasmToolchain
    Write-Host "[kurs] Budowanie frontendu WASM (kurs-web)..." -ForegroundColor Cyan
    & cargo build --locked --package kurs-web --target wasm32-unknown-unknown --no-default-features --features hydrate --target-dir "target/front"
    Assert-LastExit "cargo build kurs-web (wasm)"

    Write-Host "[kurs] Generowanie bindingow wasm-bindgen..." -ForegroundColor Cyan
    # The demangled `name` section alone is ~97 MB of the dev bundle; stripping it
    # keeps hydration under 2 s instead of ~15 s.
    & wasm-bindgen --target web --no-typescript --remove-name-section --remove-producers-section --out-dir $pkgDir --out-name kurs "target/front/wasm32-unknown-unknown/debug/kurs_web.wasm"
    Assert-LastExit "wasm-bindgen"

    Copy-Item -Path (Join-Path $pkgDir "kurs_bg.wasm") -Destination $wasmFile -Force
}

# Build kurs-server (with embedded-db feature when running persistent local PostgreSQL).
if ($useEmbeddedDb) {
    Write-Host "[kurs] Sprawdzanie / budowanie serwera (kurs-server, feature embedded-db)..." -ForegroundColor Cyan
    & cargo build --locked --package kurs-server --features embedded-db
    Assert-LastExit "cargo build kurs-server --features embedded-db"
} elseif ($Build -or (-not (Test-Path $serverExe))) {
    Write-Host "[kurs] Budowanie serwera (kurs-server)..." -ForegroundColor Cyan
    & cargo build --locked --package kurs-server
    Assert-LastExit "cargo build kurs-server"
}

# 4. Run the server (isolating TEMP/TMP/TMPDIR inside .data/tmp when using local embedded PostgreSQL).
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

if ($useEmbeddedDb) {
    $dataTmp = Join-Path $PSScriptRoot ".data\tmp"
    New-Item -ItemType Directory -Force -Path $dataTmp | Out-Null

    $prevTemp = $env:TEMP
    $prevTmp = $env:TMP
    $prevTmpDir = $env:TMPDIR
    try {
        $env:TEMP = $dataTmp
        $env:TMP = $dataTmp
        $env:TMPDIR = $dataTmp
        & $serverExe
    } finally {
        $env:TEMP = $prevTemp
        $env:TMP = $prevTmp
        $env:TMPDIR = $prevTmpDir
        # Safety net on Windows: if PowerShell aborted on Ctrl+C before kurs-server finished stopping PostgreSQL,
        # cleanly shut down our local .data\postgres cluster so port 5439 is released immediately.
        $pgPidFile = Join-Path $PSScriptRoot ".data\postgres\postmaster.pid"
        if (Test-Path $pgPidFile) {
            $pgCtl = Get-ChildItem (Join-Path $PSScriptRoot ".data\pg-cache") -Filter "pg_ctl.exe" -Recurse -ErrorAction SilentlyContinue |
                Select-Object -First 1
            if ($pgCtl) {
                $prevEap = $ErrorActionPreference
                $ErrorActionPreference = "Continue"
                try {
                    & $pgCtl.FullName stop -D (Join-Path $PSScriptRoot ".data\postgres") -m fast -w 2>$null | Out-Null
                } finally {
                    $ErrorActionPreference = $prevEap
                }
            }
        }
    }
} else {
    & $serverExe
}
