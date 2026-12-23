<#
.SYNOPSIS
    Initializes ~100 realistic, loginable Polish sample activities, organizers, customers, bookings, and chats via the live API.
.DESCRIPTION
    Reads `scripts/demo-catalog.json` and idempotently creates all organizer accounts, profiles,
    published activities, groups, upcoming sessions, customer accounts with participants,
    real bookings, and sample group/direct chat messages.

    Requires the Kursingo API server to be running (e.g. via `.\start.ps1` or `.\start-api.ps1`).
.EXAMPLE
    .\scripts\init-demo-data.ps1
.EXAMPLE
    .\scripts\init-demo-data.ps1 -ApiOrigin "http://127.0.0.1:8080" -Password "Kursingo123!"
#>
param(
    [string]$ApiOrigin = "",
    [string]$Password = "Kursingo123!",
    [string]$CatalogPath = "",
    [switch]$KeepLegacyLockedSeed
)

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $repoRoot

if ([string]::IsNullOrWhiteSpace($CatalogPath)) {
    $CatalogPath = Join-Path $PSScriptRoot "demo-catalog.json"
}
if (-not (Test-Path $CatalogPath)) {
    throw "Brak pliku katalogu testowego: $CatalogPath"
}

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
if ([string]::IsNullOrWhiteSpace($ApiOrigin)) {
    $configured = Read-DotEnvValue -Path $envFile -Key "API_ORIGIN"
    if (-not [string]::IsNullOrWhiteSpace($configured)) {
        $ApiOrigin = $configured.TrimEnd("/")
    } else {
        $ApiOrigin = "http://127.0.0.1:8080"
    }
} else {
    $ApiOrigin = $ApiOrigin.TrimEnd("/")
}

function Get-HttpStatusCode {
    param($Exception)
    try {
        if ($Exception.Response -and $Exception.Response.StatusCode) {
            return [int]$Exception.Response.StatusCode
        }
    } catch {}
    return 0
}

function Invoke-ApiJson {
    param(
        [string]$Method,
        [string]$Path,
        $Body = $null,
        [Microsoft.PowerShell.Commands.WebRequestSession]$Session = $null
    )

    $uri = "$ApiOrigin$Path"
    $params = @{
        Uri             = $uri
        Method          = $Method
        UseBasicParsing = $true
        ErrorAction     = "Stop"
    }
    if ($null -ne $Session) {
        $params["WebSession"] = $Session
    }
    if ($null -ne $Body) {
        $json = $Body | ConvertTo-Json -Depth 12 -Compress
        $params["Body"] = [System.Text.Encoding]::UTF8.GetBytes($json)
        $params["ContentType"] = "application/json; charset=utf-8"
    }

    $resp = Invoke-WebRequest @params
    if ([string]::IsNullOrWhiteSpace($resp.Content)) {
        return $null
    }
    $bytes = $resp.RawContentStream.ToArray()
    if ($bytes.Length -gt 0) {
        $utf8Text = [System.Text.Encoding]::UTF8.GetString($bytes)
        return ($utf8Text | ConvertFrom-Json)
    }
    return ($resp.Content | ConvertFrom-Json)
}

function Get-AuthenticatedSession {
    param(
        [string]$Email,
        [string]$DisplayName,
        [string]$UserPassword
    )

    $session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
    try {
        $user = Invoke-ApiJson -Method "POST" -Path "/api/v1/auth/register" -Session $session -Body @{
            email        = $Email
            password     = $UserPassword
            display_name = $DisplayName
        }
        return @{ Session = $session; User = $user; Created = $true }
    } catch {
        $status = Get-HttpStatusCode $_.Exception
        if ($status -eq 409) {
            $session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
            $user = Invoke-ApiJson -Method "POST" -Path "/api/v1/auth/login" -Session $session -Body @{
                email    = $Email
                password = $UserPassword
            }
            return @{ Session = $session; User = $user; Created = $false }
        }
        throw
    }
}

function Run-OptionalPsql {
    param([string]$Sql)

    $psqlExe = $null
    $cached = Get-ChildItem (Join-Path $repoRoot ".data\pg-cache") -Filter "psql.exe" -Recurse -ErrorAction SilentlyContinue |
        Select-Object -First 1
    if ($cached) {
        $psqlExe = $cached.FullName
    } else {
        $cmd = Get-Command psql -ErrorAction SilentlyContinue
        if ($cmd) { $psqlExe = $cmd.Source }
    }

    if (-not $psqlExe) { return $false }

    $dbUrl = [System.Environment]::GetEnvironmentVariable("DATABASE_URL")
    if ([string]::IsNullOrWhiteSpace($dbUrl)) {
        $dbUrl = Read-DotEnvValue -Path $envFile -Key "DATABASE_URL"
    }
    if ([string]::IsNullOrWhiteSpace($dbUrl)) {
        $pgPort = Read-DotEnvValue -Path $envFile -Key "EMBEDDED_PG_PORT"
        if ([string]::IsNullOrWhiteSpace($pgPort)) { $pgPort = "5439" }
        $dbUrl = "postgres://postgres:kurs_dev_password@127.0.0.1:${pgPort}/kurs_dev"
    }

    $tmpSql = Join-Path $repoRoot ".data\tmp\init-demo-data.sql"
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $tmpSql) | Out-Null
    [System.IO.File]::WriteAllText($tmpSql, $Sql, (New-Object System.Text.UTF8Encoding($false)))

    try {
        & $psqlExe $dbUrl -v ON_ERROR_STOP=1 -f $tmpSql 2>&1 | Out-Null
        return ($LASTEXITCODE -eq 0)
    } finally {
        Remove-Item $tmpSql -Force -ErrorAction SilentlyContinue
    }
}

# 1. Load catalog JSON (UTF-8)
$catalogRaw = [System.IO.File]::ReadAllText($CatalogPath, [System.Text.Encoding]::UTF8)
$catalog = $catalogRaw | ConvertFrom-Json

$totalPlanned = 0
foreach ($o in $catalog.organizers) { $totalPlanned += @($o.activities).Count }

# 2. Verify API availability
Write-Host "[seed] Sprawdzanie dostepnosci API pod $ApiOrigin ..." -ForegroundColor Cyan
try {
    $health = Invoke-ApiJson -Method "GET" -Path "/health"
    Write-Host "[seed] API gotowe (status: $($health.status), env: $($health.environment))" -ForegroundColor Green
} catch {
    throw "API nie odpowiada pod $ApiOrigin. Uruchom najpierw .\start.ps1 lub .\start-api.ps1."
}

# 3. Clean legacy locked demo accounts (`demo-*@kurs.local`) if present
if (-not $KeepLegacyLockedSeed) {
    $cleanupSql = @"
DELETE FROM bookings
WHERE activity_id IN (
    SELECT a.id FROM activities a
    JOIN organizer_profiles op ON op.id = a.organizer_id
    JOIN users u ON u.id = op.user_id
    WHERE u.email LIKE 'demo-%@kurs.local'
);
DELETE FROM activities
WHERE organizer_id IN (
    SELECT op.id FROM organizer_profiles op
    JOIN users u ON u.id = op.user_id
    WHERE u.email LIKE 'demo-%@kurs.local'
);
DELETE FROM organizer_profiles
WHERE user_id IN (SELECT id FROM users WHERE email LIKE 'demo-%@kurs.local');
DELETE FROM users WHERE email LIKE 'demo-%@kurs.local';
"@
    if (Run-OptionalPsql -Sql $cleanupSql) {
        Write-Host "[seed] Wyczyszczono stare zablokowane konta demo-*@kurs.local (jesli istnialy)." -ForegroundColor DarkGray
    }
}

# 4. Seed organizers, activities, groups, and sessions
$organizerSessions = @{}
$activityCatalogBySlug = @{}
$featuredSlugs = @()
$createdActivities = 0
$createdSessions = 0
$processedActivities = 0

Write-Host "[seed] Inicjalizacja $(@($catalog.organizers).Count) organizatorow i $totalPlanned zajec..." -ForegroundColor Cyan

$todayUtc = [DateTime]::UtcNow.Date

foreach ($org in $catalog.organizers) {
    $auth = Get-AuthenticatedSession -Email $org.email -DisplayName $org.display_name -UserPassword $Password
    $session = $auth.Session
    $organizerSessions[$org.email] = $session

    Invoke-ApiJson -Method "POST" -Path "/api/v1/auth/mode" -Session $session -Body @{ mode = "organizer" } | Out-Null
    Invoke-ApiJson -Method "PUT" -Path "/api/v1/organizer/profile" -Session $session -Body @{
        display_name = $org.display_name
        bio          = $org.bio
        website_url  = $org.website_url
        city         = $org.city
    } | Out-Null

    $existingList = Invoke-ApiJson -Method "GET" -Path "/api/v1/organizer/activities" -Session $session
    $existingBySlug = @{}
    foreach ($item in $existingList.items) {
        $existingBySlug[$item.slug] = $item
    }

    foreach ($act in $org.activities) {
        if ($act.featured -eq $true) {
            $featuredSlugs += $act.slug
        }

        $detail = $null
        if ($existingBySlug.ContainsKey($act.slug)) {
            $detail = Invoke-ApiJson -Method "GET" -Path "/api/v1/organizer/activities/$($existingBySlug[$act.slug].id)" -Session $session
        } else {
            $initialGroups = @()
            foreach ($g in $act.groups) {
                $initialGroups += @{
                    name           = $g.name
                    schedule_label = $g.schedule_label
                    capacity       = [int]$g.capacity
                    starts_on      = $todayUtc.ToString("yyyy-MM-dd")
                    ends_on        = $null
                    is_active      = $true
                }
            }

            $detail = Invoke-ApiJson -Method "POST" -Path "/api/v1/organizer/activities" -Session $session -Body @{
                slug            = $act.slug
                title           = $act.title
                summary         = $act.summary
                description     = $act.description
                category_slug   = $act.category_slug
                delivery_mode   = $act.delivery_mode
                price_minor     = [int64]$act.price_minor
                price_unit      = $act.price_unit
                min_age_years   = $act.min_age_years
                max_age_years   = $act.max_age_years
                city            = $act.city
                address_line    = $act.address_line
                cover_image_url = $act.cover_image_url
                status          = "published"
                initial_groups  = $initialGroups
            }
            $createdActivities++
        }

        foreach ($groupDef in $act.groups) {
            $matchedGroup = $detail.groups | Where-Object { $_.name -eq $groupDef.name } | Select-Object -First 1
            if (-not $matchedGroup) { continue }

            $existingStarts = @{}
            foreach ($s in $matchedGroup.sessions) {
                if ($s.status -eq "scheduled") {
                    $existingStarts[$s.starts_at.Substring(0, 10)] = $true
                }
            }

            $sessionsCount = if ($groupDef.sessions_count) { [int]$groupDef.sessions_count } else { 3 }
            for ($week = 0; $week -lt $sessionsCount; $week++) {
                $day = $todayUtc.AddDays([int]$groupDef.start_offset_days + ($week * 7))
                $dayKey = $day.ToString("yyyy-MM-dd")
                if ($existingStarts.ContainsKey($dayKey)) { continue }

                $startsAt = $day.AddHours([int]$groupDef.hour_utc)
                $endsAt = $startsAt.AddMinutes([int]$groupDef.duration_min)

                $detail = Invoke-ApiJson -Method "POST" -Path "/api/v1/organizer/groups/$($matchedGroup.id)/sessions" -Session $session -Body @{
                    starts_at         = $startsAt.ToString("yyyy-MM-ddTHH:mm:ssZ")
                    ends_at           = $endsAt.ToString("yyyy-MM-ddTHH:mm:ssZ")
                    capacity_override = $null
                }
                $createdSessions++
            }
        }

        $activityCatalogBySlug[$act.slug] = @{
            Detail         = $detail
            OrganizerEmail = $org.email
        }

        $processedActivities++
        if (($processedActivities % 20 -eq 0) -or ($processedActivities -eq $totalPlanned)) {
            Write-Host "[seed]   Przetworzono $processedActivities / $totalPlanned zajec..." -ForegroundColor DarkCyan
        }
    }
}

# 5. Seed customers, participants, bookings, and realistic chat conversations
Write-Host "[seed] Tworzenie $(@($catalog.customers).Count) kont uczestnikow, rezerwacji i rozmow..." -ForegroundColor Cyan

$repliesBySlug = @{}
foreach ($prop in $catalog.organizer_replies.PSObject.Properties) {
    $repliesBySlug[$prop.Name] = $prop.Value
}

$createdBookings = 0

foreach ($cust in $catalog.customers) {
    $auth = Get-AuthenticatedSession -Email $cust.email -DisplayName $cust.display_name -UserPassword $Password
    $session = $auth.Session

    $participantsResp = Invoke-ApiJson -Method "GET" -Path "/api/v1/participants" -Session $session
    $participants = @($participantsResp.items)

    foreach ($child in $cust.children) {
        $exists = $participants | Where-Object { $_.first_name -eq $child.first_name } | Select-Object -First 1
        if (-not $exists) {
            $created = Invoke-ApiJson -Method "POST" -Path "/api/v1/participants" -Session $session -Body @{
                first_name = $child.first_name
                last_name  = $child.last_name
                birth_year = $child.birth_year
                notes      = $child.notes
            }
            $participants += $created
        }
    }

    $existingBookingsResp = Invoke-ApiJson -Method "GET" -Path "/api/v1/bookings" -Session $session
    $existingBookings = @($existingBookingsResp.items)

    foreach ($b in $cust.bookings) {
        $entry = $activityCatalogBySlug[$b.slug]
        if (-not $entry) { continue }

        $participant = $participants | Where-Object { $_.first_name -eq $b.participant_first } | Select-Object -First 1
        if (-not $participant) { $participant = $participants | Select-Object -First 1 }
        if (-not $participant) { continue }

        $firstGroup = $entry.Detail.groups | Select-Object -First 1
        if (-not $firstGroup) { continue }
        $firstSession = $firstGroup.sessions | Where-Object { $_.status -eq "scheduled" } | Select-Object -First 1
        if (-not $firstSession) { continue }

        $alreadyBooked = $existingBookings | Where-Object {
            $_.activity_slug -eq $b.slug -and
            $_.participant_id -eq $participant.id -and
            $_.status -eq "confirmed"
        } | Select-Object -First 1

        $bookingSummary = $alreadyBooked
        if (-not $alreadyBooked) {
            try {
                $bookingSummary = Invoke-ApiJson -Method "POST" -Path "/api/v1/bookings" -Session $session -Body @{
                    session_id     = $firstSession.id
                    participant_id = $participant.id
                }
                $createdBookings++
            } catch {
                if ((Get-HttpStatusCode $_.Exception) -ne 409) { throw }
            }
        }

        if ($bookingSummary -and $bookingSummary.group_chat_thread_id -and -not [string]::IsNullOrWhiteSpace($b.message)) {
            $threadId = $bookingSummary.group_chat_thread_id
            $msgs = Invoke-ApiJson -Method "GET" -Path "/api/v1/chat/threads/$threadId/messages" -Session $session
            if (-not ($msgs.items | Where-Object { $_.body -eq $b.message })) {
                Invoke-ApiJson -Method "POST" -Path "/api/v1/chat/threads/$threadId/messages" -Session $session -Body @{
                    body = $b.message
                } | Out-Null
            }

            if ($repliesBySlug.ContainsKey($b.slug)) {
                $replyText = $repliesBySlug[$b.slug]
                $orgSession = $organizerSessions[$entry.OrganizerEmail]
                if ($orgSession -and -not ($msgs.items | Where-Object { $_.body -eq $replyText })) {
                    Invoke-ApiJson -Method "POST" -Path "/api/v1/chat/threads/$threadId/messages" -Session $orgSession -Body @{
                        body = $replyText
                    } | Out-Null
                }
            }
        }
    }

    if ($null -ne $cust.direct_chat) {
        $dm = $cust.direct_chat
        $entry = $activityCatalogBySlug[$dm.slug]
        if ($entry) {
            $thread = Invoke-ApiJson -Method "POST" -Path "/api/v1/chat/activities/$($dm.slug)/direct" -Session $session -Body @{
                initial_message = $null
            }
            $msgs = Invoke-ApiJson -Method "GET" -Path "/api/v1/chat/threads/$($thread.id)/messages" -Session $session
            if (-not ($msgs.items | Where-Object { $_.body -eq $dm.message })) {
                Invoke-ApiJson -Method "POST" -Path "/api/v1/chat/threads/$($thread.id)/messages" -Session $session -Body @{
                    body = $dm.message
                } | Out-Null
            }
            $orgSession = $organizerSessions[$entry.OrganizerEmail]
            if ($orgSession -and -not ($msgs.items | Where-Object { $_.body -eq $dm.reply })) {
                Invoke-ApiJson -Method "POST" -Path "/api/v1/chat/threads/$($thread.id)/messages" -Session $orgSession -Body @{
                    body = $dm.reply
                } | Out-Null
            }
        }
    }
}

# 6. Mark seeded organizers as verified and showcase activities as featured (when local psql is available)
$orgEmailsSql = ($catalog.organizers | ForEach-Object { "'$($_.email)'" }) -join ", "
$featuredSql = ($featuredSlugs | ForEach-Object { "'$_'" }) -join ", "
$highlightSql = @"
UPDATE organizer_profiles
SET verified_at = COALESCE(verified_at, NOW())
WHERE user_id IN (SELECT id FROM users WHERE email IN ($orgEmailsSql));
"@
if ($featuredSlugs.Count -gt 0) {
    $highlightSql += "`nUPDATE activities SET is_featured = TRUE WHERE slug IN ($featuredSql);"
}
if (Run-OptionalPsql -Sql $highlightSql) {
    Write-Host "[seed] Oznaczono zweryfikowanych organizatorow i wyroznione zajecia." -ForegroundColor Green
}

Write-Host ""
Write-Host "[seed] Gotowe! Utworzono $createdActivities nowych zajec, $createdSessions terminow i $createdBookings rezerwacji." -ForegroundColor Green
Write-Host ""
Write-Host "Konta testowe (haslo dla wszystkich: $Password):" -ForegroundColor Cyan
Write-Host "  Organizatorzy ($(@($catalog.organizers).Count)):" -ForegroundColor Yellow
foreach ($org in $catalog.organizers) {
    Write-Host ("    - {0,-32} ({1}, {2} — {3} zajec)" -f $org.email, $org.display_name, $org.city, @($org.activities).Count)
}
Write-Host "  Uczestnicy / rodzice ($(@($catalog.customers).Count)):" -ForegroundColor Yellow
foreach ($cust in $catalog.customers) {
    Write-Host ("    - {0,-32} ({1})" -f $cust.email, $cust.display_name)
}
Write-Host ""
