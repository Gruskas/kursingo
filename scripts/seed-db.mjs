#!/usr/bin/env node
/**
 * Initializes realistic, loginable Polish sample activities, organizers (including rich
 * showcase profiles and organizers enrolled in other activities), regular customers,
 * bookings, favorites, chats, and verified reviews via the live Kursingo API
 * (`scripts/seed-catalog.json`).
 *
 * Requires the Kursingo API server to be running (e.g. via `just dev` or `just api`).
 *
 * Usage:
 *   node scripts/seed-db.mjs [--api-origin <url>] [--password <pass>] [--catalog <path>] [--docker] [--database-url <url>] [--keep-legacy-locked-seed]
 */
import fs from "node:fs";
import path from "node:path";
import {
  envFilePath,
  findPsqlExecutable,
  repoRoot,
  requireFlagValue,
  resolveActiveDatabaseUrl,
  resolveConfigValue,
  runPsqlScript,
} from "./lib/env.mjs";

function parseArgs(argv) {
  const opts = {
    apiOrigin: "",
    password: "Kursingo123!",
    catalogPath: "",
    databaseUrl: "",
    docker: false,
    keepLegacyLockedSeed: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case "--api-origin":
        opts.apiOrigin = requireFlagValue(argv, i, arg);
        i++;
        break;
      case "--password":
        opts.password = requireFlagValue(argv, i, arg);
        i++;
        break;
      case "--catalog":
        opts.catalogPath = requireFlagValue(argv, i, arg);
        i++;
        break;
      case "--database-url":
        opts.databaseUrl = requireFlagValue(argv, i, arg);
        i++;
        break;
      case "--docker":
        opts.docker = true;
        break;
      case "--keep-legacy-locked-seed":
        opts.keepLegacyLockedSeed = true;
        break;
      case "--help":
      case "-h":
        console.log(
          "Uzycie: node scripts/seed-db.mjs [--api-origin <url>] [--password <pass>] [--catalog <path>] [--docker] [--database-url <url>] [--keep-legacy-locked-seed]"
        );
        process.exit(0);
      default:
        throw new Error(`Nieznana flaga: ${arg}`);
    }
  }
  return opts;
}

class CookieJar {
  constructor() {
    this.cookies = new Map();
  }

  updateFromResponse(response) {
    const headers =
      typeof response.headers.getSetCookie === "function"
        ? response.headers.getSetCookie()
        : [];
    for (const raw of headers) {
      const pair = raw.split(";")[0];
      const eq = pair.indexOf("=");
      if (eq < 1) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (value === "" || /max-age=0/i.test(raw)) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }
  }

  toHeader() {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  }
}

function createApiClient(apiOrigin) {
  async function sendWithRetry(method, apiPath, { body, rawBody, contentType, jar } = {}) {
    const maxRetries = 8;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const headers = {};
      if (jar) {
        const cookieHeader = jar.toHeader();
        if (cookieHeader) headers.Cookie = cookieHeader;
      }
      const init = { method, headers };
      if (rawBody !== undefined) {
        if (contentType) headers["Content-Type"] = contentType;
        init.body = rawBody;
      } else if (body !== undefined) {
        headers["Content-Type"] = "application/json; charset=utf-8";
        init.body = JSON.stringify(body);
      }

      const resp = await fetch(`${apiOrigin}${apiPath}`, init);
      if (jar) jar.updateFromResponse(resp);

      if (resp.status === 429 && attempt < maxRetries) {
        const retryAfterHeader = Number(resp.headers.get("retry-after"));
        const waitSecs =
          Number.isFinite(retryAfterHeader) && retryAfterHeader > 0
            ? Math.ceil(retryAfterHeader) + 1
            : 5;
        console.log(
          `[seed] Limit zadan API (429 na ${method} ${apiPath}) — czekam ${waitSecs} s i ponawiam...`
        );
        await new Promise((r) => setTimeout(r, waitSecs * 1000));
        continue;
      }

      const text = await resp.text();
      if (!resp.ok) {
        const err = new Error(`HTTP ${resp.status} ${method} ${apiPath}: ${text.slice(0, 300)}`);
        err.status = resp.status;
        throw err;
      }
      if (!text.trim()) return null;
      return JSON.parse(text);
    }
  }

  return {
    json: (method, apiPath, opts = {}) => sendWithRetry(method, apiPath, opts),
    uploadBytes: (method, apiPath, bytes, contentType, jar) =>
      sendWithRetry(method, apiPath, { rawBody: bytes, contentType, jar }),
  };
}

async function runPsqlBatch(sql, dbOpts, { required = false } = {}) {
  const psqlExe = findPsqlExecutable();
  if (!psqlExe) {
    if (required) {
      throw new Error(
        "Nie znaleziono psql (ani w .data/pg-cache, ani w PATH), wiec nie mozna zapisac opinii i weryfikacji."
      );
    }
    return false;
  }
  const dbUrl = await resolveActiveDatabaseUrl(envFilePath, dbOpts);
  const res = runPsqlScript(psqlExe, dbUrl, sql, "seed-db.sql", { quiet: true });
  if (res.error) {
    const msg = `Blad uruchomienia psql: ${res.error.message}`;
    if (required) throw new Error(msg);
    console.error(`[seed] ${msg}`);
    return false;
  }
  if (res.status !== 0) {
    const errText = String(res.stderr || res.stdout || "").trim();
    const msg = `Blad SQL (kod ${res.status}): ${errText.slice(0, 800)}`;
    if (required) throw new Error(msg);
    console.error(`[seed] ${msg}`);
    return false;
  }
  return true;
}

function formatUtcDate(date) {
  return date.toISOString().slice(0, 10);
}

function formatUtcIsoSeconds(date) {
  return `${date.toISOString().slice(0, 19)}Z`;
}

function escapeSqlLiteral(str) {
  return String(str).replace(/'/g, "''");
}

function resolvePublicImagePath(publicUrl) {
  if (!publicUrl) return null;
  const filename = path.basename(publicUrl);
  const full = path.join(repoRoot, "web", "public", "images", filename);
  return fs.existsSync(full) ? full : null;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  process.chdir(repoRoot);

  const appEnv = resolveConfigValue(envFilePath, "APP_ENV", "dev").toLowerCase();
  if (appEnv !== "dev" && appEnv !== "development") {
    throw new Error(
      `[seed] Odmowa uruchomienia seed-db.mjs dla APP_ENV='${appEnv}'. Skrypt demo moze dzialac wylacznie w srodowisku dev.`
    );
  }

  const catalogPath =
    opts.catalogPath || path.join(repoRoot, "scripts", "seed-catalog.json");
  if (!fs.existsSync(catalogPath)) {
    throw new Error(`Brak pliku katalogu testowego: ${catalogPath}`);
  }

  const rawOrigin =
    opts.apiOrigin || resolveConfigValue(envFilePath, "API_ORIGIN", "http://127.0.0.1:8080");
  const apiOrigin = rawOrigin.replace(/\/+$/, "");
  const api = createApiClient(apiOrigin);
  const invokeApiJson = api.json;
  const dbOpts = { explicitUrl: opts.databaseUrl, docker: opts.docker };

  async function getAuthenticatedSession(email, displayName, password) {
    const jar = new CookieJar();
    try {
      const user = await invokeApiJson("POST", "/api/v1/auth/register", {
        jar,
        body: {
          email,
          password,
          display_name: displayName,
          date_of_birth: "1990-01-15",
          accepted_terms: true,
        },
      });
      return { jar, user, created: true };
    } catch (err) {
      if (err.status === 409) {
        const loginJar = new CookieJar();
        const user = await invokeApiJson("POST", "/api/v1/auth/login", {
          jar: loginJar,
          body: { email, password },
        });
        return { jar: loginJar, user, created: false };
      }
      throw err;
    }
  }

  let uploadedAvatars = 0;
  async function ensureAvatar(auth, avatarImageUrl) {
    if (!avatarImageUrl || auth.user?.avatar_url) return;
    const localFile = resolvePublicImagePath(avatarImageUrl);
    if (!localFile) return;
    const bytes = fs.readFileSync(localFile);
    await api.uploadBytes("POST", "/api/v1/account/avatar", bytes, "image/jpeg", auth.jar);
    uploadedAvatars++;
  }

  // 1. Load catalog JSON (UTF-8)
  const catalog = JSON.parse(fs.readFileSync(catalogPath, "utf8"));
  const organizers = catalog.organizers || [];
  const customers = catalog.customers || [];
  const activityReviews = catalog.activity_reviews || [];
  const organizerReviews = catalog.organizer_reviews || [];
  const totalPlanned = organizers.reduce((sum, o) => sum + (o.activities || []).length, 0);

  // 2. Verify API availability
  console.log(`[seed] Sprawdzanie dostepnosci API pod ${apiOrigin} ...`);
  let health;
  try {
    health = await invokeApiJson("GET", "/health");
    console.log(`[seed] API gotowe (status: ${health.status}, env: ${health.environment})`);
  } catch {
    throw new Error(`API nie odpowiada pod ${apiOrigin}. Uruchom najpierw \`just dev\` lub \`just api\`.`);
  }
  if (health?.environment && health.environment !== "dev") {
    throw new Error(
      `[seed] Docelowe API dziala w trybie '${health.environment}', nie 'dev' — przerwano seedowanie.`
    );
  }

  // 3. Clean legacy locked demo accounts (`demo-*@kursingo.local`) if present
  if (!opts.keepLegacyLockedSeed) {
    const cleanupSql = `DELETE FROM bookings
WHERE activity_id IN (
    SELECT a.id FROM activities a
    JOIN organizer_profiles op ON op.id = a.organizer_id
    JOIN users u ON u.id = op.user_id
    WHERE u.email LIKE 'demo-%@kursingo.local'
);
DELETE FROM activities
WHERE organizer_id IN (
    SELECT op.id FROM organizer_profiles op
    JOIN users u ON u.id = op.user_id
    WHERE u.email LIKE 'demo-%@kursingo.local'
);
DELETE FROM organizer_profiles
WHERE user_id IN (SELECT id FROM users WHERE email LIKE 'demo-%@kursingo.local');
DELETE FROM users WHERE email LIKE 'demo-%@kursingo.local';
`;
    if (await runPsqlBatch(cleanupSql, dbOpts)) {
      console.log("[seed] Wyczyszczono stare zablokowane konta demo-*@kursingo.local (jesli istnialy).");
    }
  }

  // 4. Seed organizers, rich profiles, avatars, activities, groups, and sessions
  const accountSessions = new Map();
  const organizerSessions = new Map();
  const organizerProfiles = new Map();
  const activityCatalogBySlug = new Map();
  const featuredSlugs = [];
  let createdActivities = 0;
  let createdSessions = 0;
  let processedActivities = 0;

  console.log(`[seed] Inicjalizacja ${organizers.length} organizatorow i ${totalPlanned} zajec...`);

  const now = new Date();
  const todayUtcMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const todayUtcStr = formatUtcDate(new Date(todayUtcMs));

  for (const org of organizers) {
    const auth = await getAuthenticatedSession(org.email, org.display_name, opts.password);
    const jar = auth.jar;
    organizerSessions.set(org.email, jar);
    accountSessions.set(org.email, auth);

    await ensureAvatar(auth, org.avatar_image);
    await invokeApiJson("POST", "/api/v1/auth/mode", { jar, body: { mode: "organizer" } });
    const profile = await invokeApiJson("PUT", "/api/v1/organizer/profile", {
      jar,
      body: {
        display_name: org.display_name,
        tagline: org.tagline ?? null,
        bio: org.bio ?? null,
        website_url: org.website_url ?? null,
        city: org.city ?? null,
        banner_image_url: org.banner_image_url ?? null,
        phone: org.phone ?? null,
        contact_email: org.contact_email ?? null,
        instagram_url: org.instagram_url ?? null,
        facebook_url: org.facebook_url ?? null,
      },
    });
    if (profile) {
      organizerProfiles.set(org.email, profile);
    }

    const existingList = await invokeApiJson("GET", "/api/v1/organizer/activities", { jar });
    const existingBySlug = new Map((existingList.items || []).map((item) => [item.slug, item]));

    for (const act of org.activities || []) {
      if (act.featured === true) featuredSlugs.push(act.slug);

      let detail;
      const existing = existingBySlug.get(act.slug);
      if (existing) {
        detail = await invokeApiJson("GET", `/api/v1/organizer/activities/${existing.id}`, { jar });
      } else {
        const initialGroups = (act.groups || []).map((g) => ({
          name: g.name,
          schedule_label: g.schedule_label,
          capacity: Number(g.capacity),
          starts_on: todayUtcStr,
          ends_on: null,
          is_active: true,
        }));

        detail = await invokeApiJson("POST", "/api/v1/organizer/activities", {
          jar,
          body: {
            slug: act.slug,
            title: act.title,
            summary: act.summary,
            description: act.description,
            category_slug: act.category_slug,
            delivery_mode: act.delivery_mode,
            price_minor: Number(act.price_minor),
            price_unit: act.price_unit,
            min_age_years: act.min_age_years,
            max_age_years: act.max_age_years,
            city: act.city,
            address_line: act.address_line,
            cover_image_url: act.cover_image_url,
            gallery_images: act.gallery_images || [],
            status: "published",
            initial_groups: initialGroups,
          },
        });
        createdActivities++;
      }

      for (const groupDef of act.groups || []) {
        const matchedGroup = (detail.groups || []).find((g) => g.name === groupDef.name);
        if (!matchedGroup) continue;

        const existingStarts = new Set(
          (matchedGroup.sessions || [])
            .filter((s) => s.status === "scheduled")
            .map((s) => String(s.starts_at).slice(0, 10))
        );

        const sessionsCount = Number(groupDef.sessions_count || 3);
        for (let week = 0; week < sessionsCount; week++) {
          const dayOffset = Number(groupDef.start_offset_days) + week * 7;
          const dayMs = todayUtcMs + dayOffset * 86_400_000;
          const dayKey = formatUtcDate(new Date(dayMs));
          if (existingStarts.has(dayKey)) continue;

          const startsAtMs = dayMs + Number(groupDef.hour_utc) * 3_600_000;
          const endsAtMs = startsAtMs + Number(groupDef.duration_min) * 60_000;

          detail = await invokeApiJson(
            "POST",
            `/api/v1/organizer/groups/${matchedGroup.id}/sessions`,
            {
              jar,
              body: {
                starts_at: formatUtcIsoSeconds(new Date(startsAtMs)),
                ends_at: formatUtcIsoSeconds(new Date(endsAtMs)),
                capacity_override: null,
              },
            }
          );
          createdSessions++;
        }
      }

      activityCatalogBySlug.set(act.slug, { detail, organizerEmail: org.email });

      processedActivities++;
      if (processedActivities % 20 === 0 || processedActivities === totalPlanned) {
        console.log(`[seed]   Przetworzono ${processedActivities} / ${totalPlanned} zajec...`);
      }
    }
  }

  // Shared helper: seed children, bookings, chat messages, direct chats, and favorites
  const repliesBySlug = catalog.organizer_replies || {};
  let createdBookings = 0;
  let createdFavorites = 0;

  async function seedParticipantInteractions(account, jar) {
    const hasChildren = (account.children || []).length > 0;
    const hasBookings = (account.bookings || []).length > 0;
    const hasFavorites = (account.favorites || []).length > 0;
    const hasDirect = Boolean(account.direct_chat);
    if (!hasChildren && !hasBookings && !hasFavorites && !hasDirect) return;

    const participantsResp = await invokeApiJson("GET", "/api/v1/participants", { jar });
    const participants = [...(participantsResp.items || [])];

    for (const child of account.children || []) {
      const exists = participants.find((p) => p.first_name === child.first_name);
      if (!exists) {
        const created = await invokeApiJson("POST", "/api/v1/participants", {
          jar,
          body: {
            first_name: child.first_name,
            last_name: child.last_name,
            birth_year: child.birth_year,
            notes: child.notes,
          },
        });
        participants.push(created);
      }
    }

    if (hasBookings) {
      const existingBookingsResp = await invokeApiJson("GET", "/api/v1/bookings", { jar });
      const existingBookings = existingBookingsResp.items || [];

      for (const b of account.bookings || []) {
        const entry = activityCatalogBySlug.get(b.slug);
        if (!entry) continue;

        const participant =
          participants.find((p) => p.first_name === b.participant_first) ||
          participants.find((p) => p.is_self) ||
          participants[0];
        if (!participant) continue;

        const firstGroup = (entry.detail.groups || [])[0];
        if (!firstGroup) continue;
        const firstSession = (firstGroup.sessions || []).find((s) => s.status === "scheduled");
        if (!firstSession) continue;

        const alreadyBooked = existingBookings.find(
          (eb) =>
            eb.activity_slug === b.slug &&
            eb.participant_id === participant.id &&
            eb.status === "confirmed"
        );

        let bookingSummary = alreadyBooked;
        if (!alreadyBooked) {
          try {
            bookingSummary = await invokeApiJson("POST", "/api/v1/bookings", {
              jar,
              body: {
                session_id: firstSession.id,
                participant_id: participant.id,
              },
            });
            createdBookings++;
          } catch (err) {
            if (err.status !== 409) throw err;
          }
        }

        if (bookingSummary?.group_chat_thread_id && b.message && b.message.trim() !== "") {
          const threadId = bookingSummary.group_chat_thread_id;
          const msgs = await invokeApiJson("GET", `/api/v1/chat/threads/${threadId}/messages`, {
            jar,
          });
          const items = msgs.items || [];

          if (!items.some((m) => m.body === b.message)) {
            await invokeApiJson("POST", `/api/v1/chat/threads/${threadId}/messages`, {
              jar,
              body: { body: b.message },
            });
          }

          const replyText = repliesBySlug[b.slug];
          if (replyText) {
            const orgJar = organizerSessions.get(entry.organizerEmail);
            if (orgJar && !items.some((m) => m.body === replyText)) {
              await invokeApiJson("POST", `/api/v1/chat/threads/${threadId}/messages`, {
                jar: orgJar,
                body: { body: replyText },
              });
            }
          }
        }
      }
    }

    if (hasFavorites) {
      const favIdsResp = await invokeApiJson("GET", "/api/v1/favorites/ids", { jar });
      const existingFavIds = new Set(favIdsResp.activity_ids || []);
      for (const slug of account.favorites || []) {
        const entry = activityCatalogBySlug.get(slug);
        if (!entry?.detail?.id || existingFavIds.has(entry.detail.id)) continue;
        await invokeApiJson("POST", `/api/v1/favorites/${entry.detail.id}`, { jar });
        existingFavIds.add(entry.detail.id);
        createdFavorites++;
      }
    }

    if (account.direct_chat) {
      const dm = account.direct_chat;
      const entry = activityCatalogBySlug.get(dm.slug);
      if (entry) {
        const thread = await invokeApiJson("POST", `/api/v1/chat/activities/${dm.slug}/direct`, {
          jar,
          body: { initial_message: null },
        });
        const msgs = await invokeApiJson("GET", `/api/v1/chat/threads/${thread.id}/messages`, {
          jar,
        });
        const items = msgs.items || [];

        if (!items.some((m) => m.body === dm.message)) {
          await invokeApiJson("POST", `/api/v1/chat/threads/${thread.id}/messages`, {
            jar,
            body: { body: dm.message },
          });
        }
        const orgJar = organizerSessions.get(entry.organizerEmail);
        if (orgJar && !items.some((m) => m.body === dm.reply)) {
          await invokeApiJson("POST", `/api/v1/chat/threads/${thread.id}/messages`, {
            jar: orgJar,
            body: { body: dm.reply },
          });
        }
      }
    }
  }

  // 5. Enroll selected organizers as participants in other organizers' activities
  const enrolledOrganizers = organizers.filter(
    (o) => (o.bookings || []).length > 0 || (o.favorites || []).length > 0
  );
  if (enrolledOrganizers.length > 0) {
    console.log(
      `[seed] Zapisywanie ${enrolledOrganizers.length} organizatorow jako uczestnikow na zajecia innych organizatorow...`
    );
    for (const org of enrolledOrganizers) {
      const jar = organizerSessions.get(org.email);
      if (jar) {
        await seedParticipantInteractions(org, jar);
      }
    }
  }

  // 6. Seed regular customers, avatars, participants, bookings, favorites, and chats
  console.log(`[seed] Tworzenie ${customers.length} kont klientow, rezerwacji, ulubionych i rozmow...`);
  for (const cust of customers) {
    const auth = await getAuthenticatedSession(cust.email, cust.display_name, opts.password);
    accountSessions.set(cust.email, auth);
    await ensureAvatar(auth, cust.avatar_image);
    await seedParticipantInteractions(cust, auth.jar);
  }

  // 7. Build complete verified review set so EVERY organizer (all 14) and EVERY activity (all 100)
  //    has realistic Polish reviews & ratings, then seed past completed sessions, attended bookings,
  //    and reviews in one fast, idempotent PostgreSQL batch (avoiding HTTP 429 delays).
  const categoryReviewPool = {
    sport: [
      { rating: 5, comment: "Świetna energia na treningu, dobra rozgrzewka i bardzo jasne wskazówki techniczne. Wracam co tydzień!" },
      { rating: 5, comment: "Kameralna grupa i trener, który naprawdę pilnuje poprawnej techniki u każdego uczestnika." },
      { rating: 4, comment: "Bardzo konkretny i dobrze ułożony trening. Po godzinie czuć przyjemne zmęczenie, choć przy pełnej sali robi się ciaśniej." },
      { rating: 5, comment: "Zero stresu i super atmosfera dla osób zaczynających od podstaw. Sprzęt w bardzo dobrym stanie." },
      { rating: 5, comment: "Punktualnie, profesjonalnie i z indywidualnym podejściem. Zdecydowanie jedne z lepszych zajęć sportowych w mieście." },
      { rating: 4, comment: "Świetnie dobrane ćwiczenia i fajna grupa. Chętnie widziałbym dodatkowe terminy w weekendy!" },
      { rating: 3, comment: "Trening merytorycznie dobry, ale tempo pod koniec było trochę za wysokie jak na grupę początkującą." },
      { rating: 5, comment: "Super organizacja od pierwszego kontaktu na czacie aż po same zajęcia. Polecam z czystym sumieniem!" },
    ],
    languages: [
      { rating: 5, comment: "W końcu zajęcia, na których naprawdę się mówi, a nie tylko wypełnia luki w ćwiczeniach. Świetny lektor!" },
      { rating: 5, comment: "Mała grupa daje komfort rozmowy bez skrępowania. Po każdych zajęciach dostajemy przydatne notatki ze słownictwem." },
      { rating: 4, comment: "Bardzo ciekawe tematy dyskusji i konkretne korekty wymowy. Czasem przydałoby się jeszcze 15 minut więcej!" },
      { rating: 5, comment: "Duży progres już po kilku spotkaniach. Lektor świetnie dopasowuje poziom i potrafi rozgadać każdego." },
      { rating: 5, comment: "Przejrzyste materiały, żywy język i bezstresowa atmosfera. Najlepszy kurs językowy, na jaki trafiłem." },
      { rating: 4, comment: "Bardzo solidne zajęcia i świetna organizacja. Duży plus za praktyczne przykłady z codziennych sytuacji." },
      { rating: 5, comment: "Sympatyczna grupa i lektor z prawdziwą pasją do języka. Polecam każdemu, kto chce przełamać barierę mówienia." },
      { rating: 4, comment: "Dobry balans między konwersacjami a powtórką gramatyki. Materiały PDF po lekcji są super pomocne." },
    ],
    music: [
      { rating: 5, comment: "Cudowna atmosfera i prowadzący z ogromną cierpliwością! Już na pierwszych zajęciach zagraliśmy pełny fragment utworu." },
      { rating: 5, comment: "Świetnie wyciszona sala, zadbane instrumenty i program dopasowany do mojego gustu muzycznego." },
      { rating: 4, comment: "Bardzo wartościowe lekcje i dużo praktycznych ćwiczeń rytmicznych do powtórki w domu." },
      { rating: 5, comment: "Nauczyciel potrafi świetnie wytłumaczyć technikę bez zbędnego żargonu. Każda lekcja daje mnóstwo satysfakcji!" },
      { rating: 5, comment: "Bezstresowa nauka od zera i fantastyczny kontakt z prowadzącym. Polecam zarówno dzieciom, jak i dorosłym." },
      { rating: 4, comment: "Świetne zajęcia i inspirująca atmosfera — jedyny minus to szybko znikające wolne terminy popołudniowe." },
      { rating: 5, comment: "Widać ogromne doświadczenie sceniczne i pedagogiczne. W końcu ćwiczenie w domu sprawia prawdziwą frajdę!" },
      { rating: 3, comment: "Prowadzący bardzo kompetentny, ale dla zupełnie początkujących pierwsze spotkanie miało sporo materiału naraz." },
    ],
    dance: [
      { rating: 5, comment: "Niesamowita dawka endorfin! Prowadząca rozbija każdy krok na proste elementy, dzięki czemu każdy nadąża." },
      { rating: 5, comment: "Jasna, przestronna sala z świetną podłogą i muzyką, która sama niesie. Wychodzę zawsze z szerokim uśmiechem!" },
      { rating: 4, comment: "Bardzo dobra rozgrzewka i świetna atmosfera w grupie. Chętnie zostałbym jeszcze pół godziny na praktykę!" },
      { rating: 5, comment: "Zero oceniania, pełne wsparcie instruktora i mnóstwo pozytywnej energii od pierwszej do ostatniej minuty." },
      { rating: 5, comment: "Świetna technika, dbałość o bezpieczne ustawienie ciała i bardzo inspirujące choreografie." },
      { rating: 4, comment: "Fajne zajęcia i bardzo sympatyczna ekipa. Czasem przy pełnej grupie trzeba uważać na przestrzeń, ale klimat świetny." },
      { rating: 5, comment: "Najlepszy sposób na rozruszanie się po pracy! Świetny kontakt z organizatorem i punktualny start." },
      { rating: 4, comment: "Dużo praktyki i czytelne instrukcje prowadzenia. Na pewno zapiszę się na kolejny cykl." },
    ],
    art: [
      { rating: 5, comment: "Prawdziwy relaks dla głowy! Świetnej jakości materiały w cenie i mnóstwo pomocnych wskazówek od prowadzącej." },
      { rating: 5, comment: "Wspaniały klimat pracowni i dużo twórczej swobody. Wyszedłem z gotową pracą, z której jestem naprawdę dumny!" },
      { rating: 4, comment: "Bardzo inspirujące warsztaty i konkretny feedback. Dwie godziny minęły w mgnieniu oka!" },
      { rating: 5, comment: "Idealne zajęcia nawet dla osób, które twierdzą, że 'nie mają talentu'. Prowadzący tłumaczy wszystko krok po kroku." },
      { rating: 5, comment: "Pięknie przygotowane stanowiska, kameralna grupa i zero pośpiechu. Zdecydowanie wrócę na kolejne warsztaty!" },
      { rating: 4, comment: "Świetne materiały i bardzo merytoryczne korekty. Przydałoby się tylko więcej terminów wieczornych." },
      { rating: 5, comment: "Cudowne miejsce pełne światła i dobrej energii. Świetny pomysł na kreatywne popołudnie." },
      { rating: 5, comment: "Wszystko zapewnione na miejscu, a prowadząca ma ogromną wiedzę warsztatową i anielską cierpliwość." },
    ],
    coding: [
      { rating: 5, comment: "Konkretne projekty zamiast nudnej teorii! Sprzęt na miejscu działa bez zarzutu, a prowadzący tłumaczy bardzo jasno." },
      { rating: 5, comment: "Mała grupa, dzięki czemu instruktor ma czas podejść do każdego stanowiska i pomóc z kodem." },
      { rating: 4, comment: "Świetny program zajęć i bardzo praktyczne zadania. Dobrze ułożone tempo od podstaw do działającego projektu." },
      { rating: 5, comment: "Zajęcia rozbudziły prawdziwą ciekawość technologii — po powrocie do domu od razu była ochota na dalsze eksperymenty!" },
      { rating: 5, comment: "Widać doświadczenie inżynierskie prowadzących. Przejrzyste materiały i świetna komunikacja na czacie grupy." },
      { rating: 4, comment: "Bardzo wartościowe warsztaty i nowoczesne zestawy. Chętnie zobaczę kontynuację na poziomie średniozaawansowanym." },
      { rating: 5, comment: "Zero lania wody — w półtorej godziny powstał działający projekt od zera. Gorąco polecam!" },
      { rating: 3, comment: "Ciekawy temat i fajny sprzęt, ale końcówka zajęć była trochę w biegu przy debugowaniu." },
    ],
    cooking: [
      { rating: 5, comment: "Pachniało obłędnie, a wszystko wyszło jak z dobrej restauracji! Świetne receptury, które łatwo powtórzyć w domu." },
      { rating: 5, comment: "Perfekcyjnie przygotowane stanowiska, najwyższej jakości składniki i prowadzący z ogromną wiedzą kulinarną." },
      { rating: 4, comment: "Pyszna zabawa i dużo konkretnych trików kuchennych. Jedyny minus to to, że nie można zjeść jeszcze więcej!" },
      { rating: 5, comment: "Kameralna grupa, wspólna degustacja przy stole i pełen plik sprawdzonych przepisów po warsztatach." },
      { rating: 5, comment: "Świetna organizacja i bardzo uważne podejście do preferencji dietetycznych. Wracamy na kolejne warsztaty!" },
      { rating: 4, comment: "Bardzo udany wieczór i mnóstwo praktycznych wskazówek, o których nie przeczyta się w książkach kucharskich." },
      { rating: 5, comment: "Niesamowity klimat w studiu kulinarnym — idealny prezent dla siebie albo na wspólne wyjście ze znajomymi." },
      { rating: 5, comment: "Krok po kroku bez stresu, a efekt końcowy przeszedł moje najśmielsze oczekiwania. Polecam!" },
    ],
  };

  const genericReplies = [
    "Bardzo dziękujemy za miłe słowa! Do zobaczenia na kolejnych zajęciach!",
    "Cieszymy się, że zajęcia się podobały — zapraszamy ponownie!",
    "Dziękujemy za opinię i super energię na spotkaniu!",
    "Dzięki za cenny feedback! Stale dopracowujemy program naszych grup.",
    "Ogromnie nam miło! Do zobaczenia następnym razem!",
  ];

  const reviewerPool = [
    ...customers.map((c) => c.email),
    ...enrolledOrganizers.map((o) => o.email),
  ];

  const allActivityReviews = [...activityReviews];
  const existingActReviewKey = new Set(
    allActivityReviews.map((r) => `${r.activity_slug}::${r.reviewer_email}`)
  );
  const existingActReviewCount = new Map();
  for (const r of allActivityReviews) {
    existingActReviewCount.set(
      r.activity_slug,
      (existingActReviewCount.get(r.activity_slug) || 0) + 1
    );
  }

  let synthCursor = 0;
  for (const org of organizers) {
    for (const act of org.activities || []) {
      const targetReviews = act.featured ? 3 : 2;
      let currentCount = existingActReviewCount.get(act.slug) || 0;
      const pool = categoryReviewPool[act.category_slug] || categoryReviewPool.sport;
      let tries = 0;
      while (currentCount < targetReviews && tries < reviewerPool.length * 2) {
        const reviewerEmail = reviewerPool[(synthCursor + tries) % reviewerPool.length];
        tries++;
        if (reviewerEmail === org.email) continue;
        const key = `${act.slug}::${reviewerEmail}`;
        if (existingActReviewKey.has(key)) continue;

        const tpl = pool[(synthCursor + currentCount) % pool.length];
        const hasReply = (synthCursor + currentCount) % 5 === 0 || (synthCursor + currentCount) % 5 === 2;
        allActivityReviews.push({
          activity_slug: act.slug,
          reviewer_email: reviewerEmail,
          rating: tpl.rating,
          comment: tpl.comment,
          reply: hasReply ? genericReplies[synthCursor % genericReplies.length] : null,
        });
        existingActReviewKey.add(key);
        currentCount++;
        synthCursor++;
      }
      existingActReviewCount.set(act.slug, currentCount);
    }
  }

  const reviewAttendancePairs = new Map();
  for (const rev of allActivityReviews) {
    reviewAttendancePairs.set(`${rev.reviewer_email}::${rev.activity_slug}`, {
      email: rev.reviewer_email,
      slug: rev.activity_slug,
    });
  }
  for (const orev of organizerReviews) {
    const org = organizers.find((o) => o.email === orev.organizer_email);
    const firstAct = org?.activities?.[0];
    if (firstAct) {
      const alreadyHasAnyForOrg = [...reviewAttendancePairs.values()].some(
        (p) =>
          p.email === orev.reviewer_email &&
          activityCatalogBySlug.get(p.slug)?.organizerEmail === orev.organizer_email
      );
      if (!alreadyHasAnyForOrg) {
        reviewAttendancePairs.set(`${orev.reviewer_email}::${firstAct.slug}`, {
          email: orev.reviewer_email,
          slug: firstAct.slug,
        });
      }
    }
  }

  let dbSqlParts = ["BEGIN;"];
  if (organizers.length > 0) {
    const orgEmailsSql = organizers.map((o) => `'${escapeSqlLiteral(o.email)}'`).join(", ");
    dbSqlParts.push(`UPDATE organizer_profiles
SET verified_at = COALESCE(verified_at, NOW()),
    verification_status = 'verified'
WHERE user_id IN (SELECT id FROM users WHERE email IN (${orgEmailsSql}));`);
  }
  if (featuredSlugs.length > 0) {
    const featuredSql = featuredSlugs.map((s) => `'${escapeSqlLiteral(s)}'`).join(", ");
    dbSqlParts.push(`UPDATE activities SET is_featured = TRUE WHERE slug IN (${featuredSql});`);
  }

  // Populate gallery_images for already-existing activities if missing
  for (const org of organizers) {
    for (const act of org.activities || []) {
      const gallery = act.gallery_images || [];
      if (gallery.length === 0) continue;
      for (let idx = 0; idx < gallery.length; idx++) {
        const imgUrl = escapeSqlLiteral(gallery[idx]);
        const actSlug = escapeSqlLiteral(act.slug);
        dbSqlParts.push(`INSERT INTO activity_images (activity_id, image_url, sort_order)
SELECT a.id, '${imgUrl}', ${idx}
FROM activities a
WHERE a.slug = '${actSlug}'
  AND NOT EXISTS (
    SELECT 1 FROM activity_images ai WHERE ai.activity_id = a.id AND ai.image_url = '${imgUrl}'
  );`);
      }
    }
  }

  // Seed idempotent completed past sessions & attended bookings for verified reviews
  for (const { email, slug } of reviewAttendancePairs.values()) {
    const eEmail = escapeSqlLiteral(email);
    const eSlug = escapeSqlLiteral(slug);
    dbSqlParts.push(`DO $$
DECLARE
    v_user_id UUID;
    v_activity_id UUID;
    v_price BIGINT;
    v_currency CHAR(3);
    v_group_id UUID;
    v_session_id UUID;
    v_participant_id UUID;
BEGIN
    SELECT id INTO v_user_id FROM users WHERE lower(email) = lower('${eEmail}');
    SELECT id, price_minor, currency INTO v_activity_id, v_price, v_currency
      FROM activities WHERE slug = '${eSlug}';
    IF v_user_id IS NULL OR v_activity_id IS NULL THEN RETURN; END IF;

    IF EXISTS (
        SELECT 1 FROM bookings
        WHERE user_id = v_user_id AND activity_id = v_activity_id AND status = 'attended'
    ) THEN
        RETURN;
    END IF;

    SELECT id INTO v_group_id
      FROM activity_groups
     WHERE activity_id = v_activity_id
     ORDER BY created_at ASC LIMIT 1;
    IF v_group_id IS NULL THEN RETURN; END IF;

    SELECT id INTO v_session_id
      FROM activity_sessions
     WHERE group_id = v_group_id AND status = 'completed' AND ends_at < NOW()
     ORDER BY ends_at DESC LIMIT 1;

    IF v_session_id IS NULL THEN
        INSERT INTO activity_sessions (group_id, starts_at, ends_at, status)
        VALUES (
            v_group_id,
            NOW() - INTERVAL '7 days' - INTERVAL '90 minutes',
            NOW() - INTERVAL '7 days',
            'completed'
        )
        RETURNING id INTO v_session_id;
    END IF;

    SELECT id INTO v_participant_id
      FROM participants
     WHERE owner_user_id = v_user_id
     ORDER BY is_self DESC, created_at ASC LIMIT 1;
    IF v_participant_id IS NULL THEN RETURN; END IF;

    INSERT INTO bookings (
        user_id, activity_id, group_id, session_id, participant_id,
        status, price_minor, currency, payment_method, payment_status
    ) VALUES (
        v_user_id, v_activity_id, v_group_id, v_session_id, v_participant_id,
        'attended', v_price, v_currency,
        CASE WHEN v_price = 0 THEN 'free' ELSE 'blik' END,
        'paid'
    )
    ON CONFLICT DO NOTHING;
END $$;`);
  }

  // Insert all verified activity reviews & organizer replies idempotently in one fast batch
  for (let i = 0; i < allActivityReviews.length; i++) {
    const rev = allActivityReviews[i];
    const eSlug = escapeSqlLiteral(rev.activity_slug);
    const eEmail = escapeSqlLiteral(rev.reviewer_email);
    const commentSql = rev.comment ? `'${escapeSqlLiteral(rev.comment)}'` : "NULL";
    const replySql = rev.reply ? `'${escapeSqlLiteral(rev.reply)}'` : "NULL";
    const daysAgo = 1 + (i % 18);
    const repliedAtSql = rev.reply ? `NOW() - INTERVAL '${Math.max(1, daysAgo - 1)} days'` : "NULL";
    dbSqlParts.push(`INSERT INTO activity_reviews (
    activity_id, user_id, rating, comment, organizer_reply, organizer_replied_at, created_at, updated_at
)
SELECT
    a.id, u.id, ${Number(rev.rating)}, ${commentSql}, ${replySql}, ${repliedAtSql},
    NOW() - INTERVAL '${daysAgo} days', NOW() - INTERVAL '${daysAgo} days'
FROM activities a
JOIN users u ON lower(u.email) = lower('${eEmail}')
WHERE a.slug = '${eSlug}'
ON CONFLICT (activity_id, user_id) DO NOTHING;`);
  }

  // Insert all verified organizer reviews & replies idempotently in one fast batch
  for (let i = 0; i < organizerReviews.length; i++) {
    const orev = organizerReviews[i];
    const eOrgEmail = escapeSqlLiteral(orev.organizer_email);
    const eReviewerEmail = escapeSqlLiteral(orev.reviewer_email);
    const commentSql = orev.comment ? `'${escapeSqlLiteral(orev.comment)}'` : "NULL";
    const replySql = orev.reply ? `'${escapeSqlLiteral(orev.reply)}'` : "NULL";
    const daysAgo = 1 + (i % 20);
    const repliedAtSql = orev.reply ? `NOW() - INTERVAL '${Math.max(1, daysAgo - 1)} days'` : "NULL";
    dbSqlParts.push(`INSERT INTO organizer_reviews (
    organizer_id, user_id, rating, comment, organizer_reply, organizer_replied_at, created_at, updated_at
)
SELECT
    op.id, u.id, ${Number(orev.rating)}, ${commentSql}, ${replySql}, ${repliedAtSql},
    NOW() - INTERVAL '${daysAgo} days', NOW() - INTERVAL '${daysAgo} days'
FROM organizer_profiles op
JOIN users ou ON ou.id = op.user_id AND lower(ou.email) = lower('${eOrgEmail}')
JOIN users u ON lower(u.email) = lower('${eReviewerEmail}')
ON CONFLICT (organizer_id, user_id) DO NOTHING;`);
  }

  dbSqlParts.push("COMMIT;");

  await runPsqlBatch(dbSqlParts.join("\n"), dbOpts, { required: true });
  const seededActivityReviewsCount = allActivityReviews.length;
  const seededOrganizerReviewsCount = organizerReviews.length;
  const seededRepliesCount =
    allActivityReviews.filter((r) => Boolean(r.reply)).length +
    organizerReviews.filter((r) => Boolean(r.reply)).length;

  console.log(
    `[seed] Zapisano weryfikacje, galerie, ${seededActivityReviewsCount} ocen zajec, ${seededOrganizerReviewsCount} ocen organizatorow i ${seededRepliesCount} odpowiedzi.`
  );

  console.log("");
  console.log(
    `[seed] Gotowe! Utworzono: ${createdActivities} zajec, ${createdSessions} terminow, ${createdBookings} rezerwacji, ${createdFavorites} ulubionych, ${uploadedAvatars} awatarow; zapewniono ${seededActivityReviewsCount} ocen zajec (100% zajec) i ${seededOrganizerReviewsCount} ocen organizatorow (100% organizatorow).`
  );
  console.log("");
  console.log(`Konta testowe (haslo dla wszystkich: ${opts.password}):`);
  console.log(`  Organizatorzy (${organizers.length}):`);
  for (const org of organizers) {
    const tags = [];
    if (org.banner_image_url) tags.push("pelny profil");
    if ((org.bookings || []).length > 0) tags.push(`zapisany na ${org.bookings.length} zaj.`);
    const extra = tags.length > 0 ? ` [${tags.join(", ")}]` : "";
    console.log(
      `    - ${String(org.email).padEnd(34)} (${org.display_name}, ${org.city} — ${(org.activities || []).length} zajec)${extra}`
    );
  }
  console.log(`  Klienci / uczestnicy (${customers.length}):`);
  for (const cust of customers) {
    const kids = (cust.children || []).length > 0 ? `, dzieci: ${cust.children.length}` : "";
    console.log(
      `    - ${String(cust.email).padEnd(34)} (${cust.display_name}${kids} — ${(cust.bookings || []).length} rezerwacji)`
    );
  }
  console.log("");
}

main().catch((err) => {
  console.error(`[seed] Blad: ${err.message}`);
  process.exit(1);
});
