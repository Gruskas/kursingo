param(
    [switch]$Build,
    [switch]$Docker,
    [switch]$InMemory,
    [switch]$ApiOnly,
    [switch]$WebOnly
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

if ($ApiOnly -and $WebOnly) {
    throw "Nie mozna uzyc -ApiOnly i -WebOnly jednoczesnie. Bez flag uruchamiana jest calosc (API + strona)."
}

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

function Resolve-ConfigValue {
    param(
        [string]$EnvPath,
        [string]$Key,
        [string]$Default
    )
    $fromEnv = [System.Environment]::GetEnvironmentVariable($Key)
    if (-not [string]::IsNullOrWhiteSpace($fromEnv)) {
        return $fromEnv.Trim()
    }
    $fromFile = Read-DotEnvValue -Path $EnvPath -Key $Key
    if (-not [string]::IsNullOrWhiteSpace($fromFile)) {
        return $fromFile.Trim()
    }
    return $Default
}

function Assert-LastExit {
    param([string]$Step)
    if ($LASTEXITCODE -ne 0) {
        throw "$Step zakonczone bledem (kod wyjscia: $LASTEXITCODE)."
    }
}

function Test-TcpPortListening {
    param([int]$Port)
    $conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    return ($null -ne $conn)
}

function Stop-LocalEmbeddedPostgresIfRunning {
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

# 1. Create .env from .env.example on first run.
$envFile = Join-Path $PSScriptRoot ".env"
$envExample = Join-Path $PSScriptRoot ".env.example"
if (-not (Test-Path $envFile) -and (Test-Path $envExample)) {
    Copy-Item $envExample $envFile
    Write-Host "[kurs] Utworzono .env na podstawie .env.example" -ForegroundColor Cyan
}

# 2. Resolve ports & origins.
$apiHost = Resolve-ConfigValue -EnvPath $envFile -Key "API_HOST" -Default "127.0.0.1"
$apiPort = Resolve-ConfigValue -EnvPath $envFile -Key "API_PORT" -Default "8080"
$webPort = Resolve-ConfigValue -EnvPath $envFile -Key "WEB_PORT" -Default "3000"
$apiOrigin = Resolve-ConfigValue -EnvPath $envFile -Key "API_ORIGIN" -Default "http://${apiHost}:$apiPort"

$runApi = -not $WebOnly
$runWeb = -not $ApiOnly

# 3. Guard against clobbering an already-running instance on the same port.
if ($runApi -and (Test-TcpPortListening -Port ([int]$apiPort))) {
    throw "Port API ($apiPort) jest juz zajety. Zatrzymaj poprzedni proces kurs-server albo ustaw inny API_PORT."
}
if ($runWeb -and (Test-TcpPortListening -Port ([int]$webPort))) {
    throw "Port strony ($webPort) jest juz zajety. Zatrzymaj poprzedni proces Next.js albo ustaw inny WEB_PORT."
}

# 4. Prepare Web UI (when running full stack or -WebOnly).
$webDir = Join-Path $PSScriptRoot "web"
if ($runWeb) {
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
        throw "Nie znaleziono Node.js. Zainstaluj Node.js 22+ (https://nodejs.org) i uruchom ponownie."
    }
    if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
        throw "Nie znaleziono npm. Zainstaluj Node.js 22+ (https://nodejs.org) i uruchom ponownie."
    }
    if (-not (Test-Path $webDir)) {
        throw "Brak katalogu web/. Uruchom migracje frontendu (Next.js) przed startem."
    }

    $nodeModulesDir = Join-Path $webDir "node_modules"
    $lockFile = Join-Path $webDir "package-lock.json"
    $pkgFile = Join-Path $webDir "package.json"
    $installedLock = Join-Path $nodeModulesDir ".package-lock.json"

    $missingNodeModules = -not (Test-Path $nodeModulesDir)
    $depsOutdated = (-not $missingNodeModules) -and (
        (-not (Test-Path $installedLock)) -or
        ((Test-Path $lockFile) -and ((Get-Item $lockFile).LastWriteTimeUtc -gt (Get-Item $installedLock).LastWriteTimeUtc)) -or
        ((Test-Path $pkgFile) -and ((Get-Item $pkgFile).LastWriteTimeUtc -gt (Get-Item $installedLock).LastWriteTimeUtc))
    )

    if ($Build -or $missingNodeModules -or $depsOutdated) {
        Push-Location $webDir
        try {
            if ($missingNodeModules -and (Test-Path $lockFile)) {
                Write-Host "[kurs] Instalowanie zaleznosci frontendu (npm ci)..." -ForegroundColor Cyan
                & npm ci
                if ($LASTEXITCODE -ne 0) {
                    Write-Host "[kurs] npm ci nie powiodlo sie - ponawiam przez npm install..." -ForegroundColor Yellow
                    & npm install
                    Assert-LastExit "npm install"
                }
            } else {
                Write-Host "[kurs] Aktualizowanie zaleznosci frontendu (npm install)..." -ForegroundColor Cyan
                & npm install
                Assert-LastExit "npm install"
            }
        } finally {
            Pop-Location
        }
    }
}

# 5. Web-only mode: run Next.js dev server pointing at API_ORIGIN.
if ($WebOnly) {
    $env:API_ORIGIN = $apiOrigin
    Write-Host ""
    Write-Host "[kurs] Tryb:             TYLKO STRONA (Next.js)" -ForegroundColor Green
    Write-Host "[kurs] Web UI (Next.js): http://127.0.0.1:$webPort" -ForegroundColor Green
    Write-Host "[kurs] Docelowe API:     $apiOrigin" -ForegroundColor Cyan
    if (-not (Test-TcpPortListening -Port ([int]$apiPort)) -and $apiOrigin -eq "http://${apiHost}:$apiPort") {
        Write-Host "[kurs] Uwaga:            API nie nasluchuje jeszcze na porcie $apiPort (mozesz uruchomic je osobno: .\start.ps1 -ApiOnly)." -ForegroundColor Yellow
    }
    Write-Host "[kurs] Zatrzymanie:      Ctrl+C" -ForegroundColor DarkGray
    Write-Host ""

    Push-Location $webDir
    try {
        & npm run dev -- --hostname 127.0.0.1 --port $webPort
    } finally {
        Pop-Location
    }
    return
}

# 6. Resolve database mode for API (external DATABASE_URL > -Docker > -InMemory > local PostgreSQL 17 in .data/).
$useEmbeddedDb = $false
$embeddedPort = Resolve-ConfigValue -EnvPath $envFile -Key "EMBEDDED_PG_PORT" -Default "5439"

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
    $configuredDbUrl = Resolve-ConfigValue -EnvPath $envFile -Key "DATABASE_URL" -Default ""
    if (-not [string]::IsNullOrWhiteSpace($configuredDbUrl)) {
        $dbMode = "PostgreSQL (z DATABASE_URL)"
    } else {
        $useEmbeddedDb = $true
        $dbMode = "lokalny PostgreSQL 17 (.data/postgres, 127.0.0.1:$embeddedPort)"
    }
}

# 7. Check Rust toolchain and build kurs-server (incremental no-op takes <1s when unchanged).
$cargoBin = Join-Path $env:USERPROFILE ".cargo\bin"
if (-not (Get-Command cargo -ErrorAction SilentlyContinue) -and (Test-Path (Join-Path $cargoBin "cargo.exe"))) {
    $env:Path = "$cargoBin;$env:Path"
}
if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
    throw "Nie znaleziono Rust/Cargo. Zainstaluj Rust 1.88+ (https://rustup.rs) i uruchom ponownie."
}

$serverExe = Join-Path $PSScriptRoot "target\debug\kurs-server.exe"
if ($useEmbeddedDb) {
    Write-Host "[kurs] Sprawdzanie / budowanie serwera (kurs-server, feature embedded-db)..." -ForegroundColor Cyan
    & cargo build --locked --package kurs-server --features embedded-db
    Assert-LastExit "cargo build kurs-server --features embedded-db"
} else {
    Write-Host "[kurs] Sprawdzanie / budowanie serwera (kurs-server)..." -ForegroundColor Cyan
    & cargo build --locked --package kurs-server
    Assert-LastExit "cargo build kurs-server"
}

$env:API_HOST = $apiHost
$env:API_PORT = $apiPort
$env:API_ORIGIN = $apiOrigin

$dataTmp = Join-Path $PSScriptRoot ".data\tmp"
$dataUploads = Join-Path $PSScriptRoot ".data\uploads"
New-Item -ItemType Directory -Force -Path $dataTmp, $dataUploads | Out-Null

$prevTemp = $env:TEMP
$prevTmp = $env:TMP
$prevTmpDir = $env:TMPDIR
$env:TEMP = $dataTmp
$env:TMP = $dataTmp
$env:TMPDIR = $dataTmp

# 8. API-only mode: run kurs-server directly in foreground.
if ($ApiOnly) {
    Write-Host ""
    Write-Host "[kurs] Tryb:             TYLKO API (Rust/Axum)" -ForegroundColor Green
    Write-Host "[kurs] API (Rust/Axum):  http://${apiHost}:$apiPort" -ForegroundColor Green
    Write-Host "[kurs] Tryb bazy:        $dbMode" -ForegroundColor Green
    Write-Host "[kurs] Zatrzymanie:      Ctrl+C" -ForegroundColor DarkGray
    Write-Host ""

    try {
        & $serverExe
    } finally {
        $env:TEMP = $prevTemp
        $env:TMP = $prevTmp
        $env:TMPDIR = $prevTmpDir
        if ($useEmbeddedDb) {
            Stop-LocalEmbeddedPostgresIfRunning
        }
    }
    return
}

# 9. Full-stack mode: start Rust API in background, wait for /health, then run Next.js in foreground.
Write-Host "[kurs] Uruchamianie API (Rust/Axum) na http://${apiHost}:$apiPort ..." -ForegroundColor Cyan

$apiProcess = $null
try {
    $apiProcess = Start-Process -FilePath $serverExe -NoNewWindow -PassThru

    $deadline = (Get-Date).AddSeconds(90)
    $ready = $false
    while ((Get-Date) -lt $deadline) {
        if ($apiProcess.HasExited) {
            throw "Proces kurs-server zakonczyl sie przed osiagnieciem gotowosci (kod: $($apiProcess.ExitCode))."
        }
        try {
            $response = Invoke-WebRequest -Uri "http://${apiHost}:$apiPort/health" -UseBasicParsing -TimeoutSec 2
            if ($response.StatusCode -eq 200) {
                $ready = $true
                break
            }
        } catch {
            Start-Sleep -Milliseconds 500
        }
    }

    if (-not $ready) {
        throw "API nie odpowiedzialo na /health w ciagu 90 sekund."
    }

    Write-Host ""
    Write-Host "[kurs] Tryb:             CALOSC (API + strona)" -ForegroundColor Green
    Write-Host "[kurs] Web UI (Next.js): http://127.0.0.1:$webPort" -ForegroundColor Green
    Write-Host "[kurs] API (Rust/Axum):  http://${apiHost}:$apiPort" -ForegroundColor Green
    Write-Host "[kurs] Tryb bazy:        $dbMode" -ForegroundColor Green
    Write-Host "[kurs] Zatrzymanie:      Ctrl+C" -ForegroundColor DarkGray
    Write-Host ""

    Push-Location $webDir
    try {
        & npm run dev -- --hostname 127.0.0.1 --port $webPort
    } finally {
        Pop-Location
    }
} finally {
    $env:TEMP = $prevTemp
    $env:TMP = $prevTmp
    $env:TMPDIR = $prevTmpDir

    if ($apiProcess -and -not $apiProcess.HasExited) {
        Write-Host "[kurs] Zatrzymywanie API..." -ForegroundColor Cyan
        Stop-Process -Id $apiProcess.Id -Force -ErrorAction SilentlyContinue
        $apiProcess.WaitForExit(10000) | Out-Null
    }

    if ($useEmbeddedDb) {
        Stop-LocalEmbeddedPostgresIfRunning
    }
}
