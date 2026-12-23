<#
.SYNOPSIS
    Clears all application data from the Kursingo PostgreSQL database while preserving schema migrations and categories.
.DESCRIPTION
    Truncates users, sessions, organizer profiles, activities, groups, sessions, participants,
    bookings, and chat tables. Keeps `_sqlx_migrations`, `categories`, and `category_translations`
    intact so the application remains ready to use immediately.

    Refuses to run when APP_ENV is set to `prod`/`production`.
.EXAMPLE
    .\scripts\reset-db.ps1
.EXAMPLE
    .\scripts\reset-db.ps1 -Force -Seed
.EXAMPLE
    .\scripts\reset-db.ps1 -Force -ClearUploads
#>
param(
    [switch]$Force,
    [switch]$ClearUploads,
    [switch]$Seed,
    [string]$DatabaseUrl = ""
)

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $repoRoot

function Read-DotEnvValue {
    param([string]$Path, [string]$Key)
    if (-not (Test-Path $Path)) { return $null }
    foreach ($line in Get-Content $Path) {
        $trimmed = $line.Trim()
        if ($trimmed -eq "" -or $trimmed.StartsWith("#")) { continue }
        $eq = $trimmed.IndexOf("=")
        if ($eq -lt 1) { continue }
        if ($trimmed.Substring(0, $eq).Trim() -ne $Key) { continue }
        $val = $trimmed.Substring($eq + 1).Trim()
        if (($val.StartsWith('"') -and $val.EndsWith('"')) -or ($val.StartsWith("'") -and $val.EndsWith("'"))) {
            $val = $val.Substring(1, $val.Length - 2)
        }
        return $val
    }
    return $null
}

$envFile = Join-Path $repoRoot ".env"

# Safety guard against running on production
$appEnv = [System.Environment]::GetEnvironmentVariable("APP_ENV")
if ([string]::IsNullOrWhiteSpace($appEnv)) {
    $appEnv = Read-DotEnvValue -Path $envFile -Key "APP_ENV"
}
if ($appEnv -and ($appEnv.Trim().ToLowerInvariant() -in @("prod", "production"))) {
    throw "Odmowa uruchomienia: APP_ENV=$appEnv. Skrypt reset-db.ps1 jest przeznaczony wylacznie dla srodowiska dev/test."
}

# Resolve PostgreSQL connection URL
if ([string]::IsNullOrWhiteSpace($DatabaseUrl)) {
    $DatabaseUrl = [System.Environment]::GetEnvironmentVariable("DATABASE_URL")
}
if ([string]::IsNullOrWhiteSpace($DatabaseUrl)) {
    $DatabaseUrl = Read-DotEnvValue -Path $envFile -Key "DATABASE_URL"
}
if ([string]::IsNullOrWhiteSpace($DatabaseUrl)) {
    $pgPort = [System.Environment]::GetEnvironmentVariable("EMBEDDED_PG_PORT")
    if ([string]::IsNullOrWhiteSpace($pgPort)) {
        $pgPort = Read-DotEnvValue -Path $envFile -Key "EMBEDDED_PG_PORT"
    }
    if ([string]::IsNullOrWhiteSpace($pgPort)) { $pgPort = "5439" }
    $DatabaseUrl = "postgres://postgres:kurs_dev_password@127.0.0.1:${pgPort}/kurs_dev"
}

# Locate psql executable (prefer project-local embedded PG cache, fallback to PATH)
$psqlExe = $null
$cachedPsql = Get-ChildItem (Join-Path $repoRoot ".data\pg-cache") -Filter "psql.exe" -Recurse -ErrorAction SilentlyContinue |
    Select-Object -First 1
if ($cachedPsql) {
    $psqlExe = $cachedPsql.FullName
} else {
    $cmd = Get-Command psql -ErrorAction SilentlyContinue
    if ($cmd) { $psqlExe = $cmd.Source }
}

if (-not $psqlExe) {
    throw "Nie znaleziono psql.exe (ani w .data\pg-cache, ani w PATH). Uruchom najpierw .\start.ps1 lub zainstaluj klienta PostgreSQL."
}

if (-not $Force) {
    Write-Host "[reset-db] Uwaga: wszystkie konta, zajecia, grupy, terminy, rezerwacje i wiadomosci czatu zostana usuniete." -ForegroundColor Yellow
    Write-Host "[reset-db] Kategorie oraz migracje SQLx pozostana nienaruszone." -ForegroundColor DarkGray
    $confirm = Read-Host "Czy na pewno wyczyscic baze danych? Wpisz 'tak', aby potwierdzic"
    if ($confirm.Trim().ToLowerInvariant() -notin @("tak", "t", "yes", "y")) {
        Write-Host "[reset-db] Anulowano." -ForegroundColor Cyan
        exit 0
    }
}

$truncateSql = @"
BEGIN;
TRUNCATE TABLE
    chat_messages,
    chat_thread_members,
    chat_threads,
    bookings,
    activity_sessions,
    activity_groups,
    activities,
    organizer_profiles,
    participants,
    password_reset_tokens,
    user_sessions,
    user_roles,
    users
RESTART IDENTITY CASCADE;
COMMIT;
"@

$tmpSql = Join-Path $repoRoot ".data\tmp\reset-db.sql"
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $tmpSql) | Out-Null
[System.IO.File]::WriteAllText($tmpSql, $truncateSql, (New-Object System.Text.UTF8Encoding($false)))

Write-Host "[reset-db] Czyszczenie bazy danych..." -ForegroundColor Cyan
try {
    & $psqlExe $DatabaseUrl -v ON_ERROR_STOP=1 -f $tmpSql
    if ($LASTEXITCODE -ne 0) {
        throw "Czyszczenie bazy nie powiodlo sie (kod wyjscia psql: $LASTEXITCODE). Upewnij sie, ze PostgreSQL / .\start.ps1 dziala."
    }
} finally {
    Remove-Item $tmpSql -Force -ErrorAction SilentlyContinue
}

if ($ClearUploads) {
    $uploadsDir = Join-Path $repoRoot ".data\uploads"
    if (Test-Path $uploadsDir) {
        Get-ChildItem -Path $uploadsDir -Force | Remove-Item -Recurse -Force
        Write-Host "[reset-db] Wyczyszczono pliki w .data\uploads." -ForegroundColor DarkGray
    }
}

Write-Host "[reset-db] Baza danych zostala wyczyszczona (kategorie i migracje zachowane)." -ForegroundColor Green

if ($Seed) {
    Write-Host "[reset-db] Uruchamianie inicjalizacji danych testowych..." -ForegroundColor Cyan
    & (Join-Path $PSScriptRoot "init-demo-data.ps1")
    exit $LASTEXITCODE
}
