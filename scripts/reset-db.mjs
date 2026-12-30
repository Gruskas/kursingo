#!/usr/bin/env node
/**
 * Clears all application data from the Kursingo PostgreSQL database while preserving
 * schema migrations (`_sqlx_migrations`) and categories (`categories`, `category_translations`).
 *
 * Refuses to run when APP_ENV is set to `prod`/`production`.
 *
 * Usage:
 *   node scripts/reset-db.mjs [--force] [--clear-uploads] [--seed] [--database-url <url>]
 */
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { spawnSync } from "node:child_process";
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
    force: false,
    clearUploads: false,
    seed: false,
    docker: false,
    databaseUrl: "",
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case "--force":
      case "-f":
        opts.force = true;
        break;
      case "--clear-uploads":
        opts.clearUploads = true;
        break;
      case "--seed":
        opts.seed = true;
        break;
      case "--docker":
        opts.docker = true;
        break;
      case "--database-url":
        opts.databaseUrl = requireFlagValue(argv, i, arg);
        i++;
        break;
      case "--help":
      case "-h":
        console.log(
          "Uzycie: node scripts/reset-db.mjs [--force] [--clear-uploads] [--seed] [--docker] [--database-url <url>]"
        );
        process.exit(0);
      default:
        throw new Error(`Nieznana flaga: ${arg}`);
    }
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  process.chdir(repoRoot);

  const appEnv = resolveConfigValue(envFilePath, "APP_ENV", "").toLowerCase();
  if (appEnv === "prod" || appEnv === "production") {
    throw new Error(
      `Odmowa uruchomienia: APP_ENV=${appEnv}. Skrypt reset-db.mjs jest przeznaczony wylacznie dla srodowiska dev/test.`
    );
  }

  const databaseUrl = await resolveActiveDatabaseUrl(envFilePath, {
    explicitUrl: opts.databaseUrl,
    docker: opts.docker,
  });
  const psqlExe = findPsqlExecutable();
  if (!psqlExe) {
    throw new Error(
      "Nie znaleziono psql (ani w .data/pg-cache, ani w PATH). Uruchom najpierw `just dev` lub zainstaluj klienta PostgreSQL."
    );
  }

  if (!opts.force) {
    console.log(
      "[reset-db] Uwaga: wszystkie konta, zajecia, grupy, terminy, rezerwacje i wiadomosci czatu zostana usuniete."
    );
    console.log("[reset-db] Kategorie oraz migracje SQLx pozostana nienaruszone.");
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    let answer = "";
    try {
      answer = await rl.question("Czy na pewno wyczyscic baze danych? Wpisz 'tak', aby potwierdzic: ");
    } finally {
      rl.close();
    }
    if (!["tak", "t", "yes", "y"].includes(answer.trim().toLowerCase())) {
      console.log("[reset-db] Anulowano.");
      return;
    }
  }

  const truncateSql = `BEGIN;
TRUNCATE TABLE
    admin_audit_log,
    notifications_outbox,
    moderation_reports,
    organizer_reviews,
    activity_reviews,
    session_waitlist,
    user_favorites,
    chat_messages,
    chat_thread_members,
    chat_threads,
    promo_code_redemptions,
    promo_codes,
    pass_ledger,
    bookings,
    series_enrollments,
    user_passes,
    pass_offers,
    orders,
    activity_sessions,
    activity_groups,
    activity_images,
    activities,
    organizer_members,
    organizer_profiles,
    participants,
    password_reset_tokens,
    user_sessions,
    user_roles,
    users
RESTART IDENTITY CASCADE;
COMMIT;
`;

  console.log("[reset-db] Czyszczenie bazy danych...");
  const result = runPsqlScript(psqlExe, databaseUrl, truncateSql, "reset-db.sql");
  if (result.error) {
    throw new Error(`Nie mozna uruchomic psql (${result.error.message}).`);
  }
  if (result.status !== 0) {
    throw new Error(
      `Czyszczenie bazy nie powiodlo sie (kod wyjscia psql: ${result.status ?? "unknown"}). Upewnij sie, ze PostgreSQL / \`just dev\` dziala.`
    );
  }

  if (opts.clearUploads) {
    const uploadsDir = path.join(repoRoot, ".data", "uploads");
    if (fs.existsSync(uploadsDir)) {
      for (const entry of fs.readdirSync(uploadsDir)) {
        fs.rmSync(path.join(uploadsDir, entry), { recursive: true, force: true });
      }
      console.log("[reset-db] Wyczyszczono pliki w .data/uploads.");
    }
  }

  console.log("[reset-db] Baza danych zostala wyczyszczona (kategorie i migracje zachowane).");

  if (opts.seed) {
    console.log("[reset-db] Uruchamianie inicjalizacji danych testowych...");
    const seedRes = spawnSync(process.execPath, [path.join(repoRoot, "scripts", "seed-db.mjs")], {
      cwd: repoRoot,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: "inherit",
    });
    process.exit(seedRes.status ?? 1);
  }
}

main().catch((err) => {
  console.error(`[reset-db] Blad: ${err.message}`);
  process.exit(1);
});
