#!/usr/bin/env node
/**
 * Grants or revokes the `admin` role for an existing active Kursingo user account.
 *
 * Usage:
 *   node scripts/grant-admin.mjs --email ops@example.com [--revoke] [--force] [--database-url <url>]
 *   node scripts/grant-admin.mjs ops@example.com [--revoke] [--force]
 */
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
    email: "",
    revoke: false,
    force: false,
    docker: false,
    databaseUrl: "",
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case "--email":
      case "-e":
        opts.email = requireFlagValue(argv, i, arg);
        i++;
        break;
      case "--revoke":
        opts.revoke = true;
        break;
      case "--force":
      case "-f":
        opts.force = true;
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
          "Uzycie: node scripts/grant-admin.mjs --email <email> [--revoke] [--force] [--docker] [--database-url <url>]"
        );
        process.exit(0);
      default:
        if (!arg.startsWith("-") && !opts.email) {
          opts.email = arg;
        } else {
          throw new Error(`Nieznany argument: ${arg}`);
        }
    }
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  process.chdir(repoRoot);

  const normalizedEmail = opts.email.trim().toLowerCase();
  if (normalizedEmail.length < 5 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(normalizedEmail)) {
    throw new Error("Podaj poprawny adres e-mail istniejacego konta.");
  }

  const appEnvNorm = resolveConfigValue(envFilePath, "APP_ENV", "dev").toLowerCase();
  if (["staging", "prod", "production"].includes(appEnvNorm) && !opts.force) {
    throw new Error(
      `Odmowa uruchomienia w srodowisku APP_ENV=${appEnvNorm} bez jawnej flagi --force.`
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

  const opMode = opts.revoke ? "revoke" : "grant";
  const escapedEmail = normalizedEmail.replace(/'/g, "''");

  const fullSql = `BEGIN;
SET LOCAL kursingo.target_email = '${escapedEmail}';
SET LOCAL kursingo.op_mode = '${opMode}';
DO $$
DECLARE
    v_email      TEXT := lower(trim(current_setting('kursingo.target_email')));
    v_mode       TEXT := current_setting('kursingo.op_mode');
    v_user_id    UUID;
    v_is_active  BOOLEAN;
    v_before_cnt BIGINT;
    v_after_cnt  BIGINT;
    v_had_role   BOOLEAN;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('kursingo_admin_roles'));

    SELECT id, is_active
      INTO v_user_id, v_is_active
      FROM users
     WHERE lower(email) = v_email;

    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Nie znaleziono konta dla adresu: %', v_email;
    END IF;

    IF NOT v_is_active AND v_mode = 'grant' THEN
        RAISE EXCEPTION 'Konto % jest nieaktywne (is_active = FALSE). Najpierw je odblokuj.', v_email;
    END IF;

    SELECT COUNT(*)::BIGINT
      INTO v_before_cnt
      FROM user_roles ur
      INNER JOIN users u ON u.id = ur.user_id
     WHERE ur.role = 'admin' AND u.is_active = TRUE;

    SELECT EXISTS(
        SELECT 1 FROM user_roles WHERE user_id = v_user_id AND role = 'admin'
    ) INTO v_had_role;

    IF v_mode = 'grant' THEN
        INSERT INTO user_roles (user_id, role)
        VALUES (v_user_id, 'admin')
        ON CONFLICT (user_id, role) DO NOTHING;
    ELSE
        IF v_had_role AND v_before_cnt <= 1 THEN
            RAISE EXCEPTION 'Nie mozna odebrac roli ostatniemu aktywnemu administratorowi.';
        END IF;

        DELETE FROM user_roles
         WHERE user_id = v_user_id AND role = 'admin';
    END IF;

    -- Always revoke active sessions so privileged TTL (12h) or privilege loss takes effect immediately.
    UPDATE user_sessions
       SET revoked_at = NOW()
     WHERE user_id = v_user_id
       AND revoked_at IS NULL;

    SELECT COUNT(*)::BIGINT
      INTO v_after_cnt
      FROM user_roles ur
      INNER JOIN users u ON u.id = ur.user_id
     WHERE ur.role = 'admin' AND u.is_active = TRUE;

    IF to_regclass('public.admin_audit_log') IS NOT NULL THEN
        INSERT INTO admin_audit_log (
            actor_user_id, actor_email, action, target_type, target_id, reason, before_state, after_state
        ) VALUES (
            NULL,
            'cli:grant-admin',
            CASE WHEN v_mode = 'grant' THEN 'system.admin.grant' ELSE 'system.admin.revoke' END,
            'user',
            v_user_id,
            'Bootstrap CLI scripts/grant-admin.mjs',
            jsonb_build_object('had_admin', v_had_role, 'active_admins_count', v_before_cnt),
            jsonb_build_object('has_admin', v_mode = 'grant', 'active_admins_count', v_after_cnt)
        );
    END IF;

    RAISE NOTICE 'Operacja % zakonczona dla %. Aktywni administratorzy: przed=%, po=%.',
        v_mode, v_email, v_before_cnt, v_after_cnt;
END $$;
COMMIT;
`;

  console.log(`[grant-admin] Srodowisko: ${appEnvNorm} | Operacja: ${opMode} | Konto: ${normalizedEmail}`);
  const result = runPsqlScript(psqlExe, databaseUrl, fullSql, "grant-admin.sql");
  if (result.error) {
    throw new Error(`Nie mozna uruchomic psql (${result.error.message}).`);
  }
  if (result.status !== 0) {
    throw new Error(`Operacja nie powiodla sie (kod wyjscia psql: ${result.status ?? "unknown"}).`);
  }

  console.log("[grant-admin] Gotowe. Aktywne sesje konta zostaly uniewaznione — uzytkownik musi zalogowac sie ponownie.");
}

main().catch((err) => {
  console.error(`[grant-admin] Blad: ${err.message}`);
  process.exit(1);
});
