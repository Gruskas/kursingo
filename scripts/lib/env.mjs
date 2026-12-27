import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const isWindows = process.platform === "win32";
export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const envFilePath = path.join(repoRoot, ".env");
export const DOCKER_DATABASE_URL =
  "postgres://kursingo:kursingo_dev_password@127.0.0.1:5432/kursingo_dev";

export function readDotEnvValue(envPath, key) {
  if (!fs.existsSync(envPath)) return null;
  const content = fs.readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex < 1) continue;
    const name = trimmed.slice(0, eqIndex).trim();
    if (name !== key) continue;
    let value = trimmed.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    return value;
  }
  return null;
}

export function resolveConfigValue(envPath, key, defaultValue = "") {
  const fromEnv = process.env[key];
  if (typeof fromEnv === "string" && fromEnv.trim() !== "") {
    return fromEnv.trim();
  }
  const fromFile = readDotEnvValue(envPath, key);
  if (typeof fromFile === "string" && fromFile.trim() !== "") {
    return fromFile.trim();
  }
  return defaultValue;
}

export function parsePort(raw, varName) {
  const value = String(raw).trim();
  if (!/^\d+$/.test(value)) {
    throw new Error(`Nieprawidlowy port dla ${varName}: '${raw}' (oczekiwano liczby 1-65535).`);
  }
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Nieprawidlowy port dla ${varName}: '${raw}' (oczekiwano zakresu 1-65535).`);
  }
  return port;
}

export function normalizeLocalHost(host) {
  const trimmed = String(host || "").trim();
  if (!trimmed || trimmed === "0.0.0.0" || trimmed === "::" || trimmed === "[::]") {
    return "127.0.0.1";
  }
  return trimmed;
}

export function requireFlagValue(argv, index, flagName) {
  const next = argv[index + 1];
  if (next === undefined || next.trim() === "" || next.startsWith("--")) {
    throw new Error(`Flaga ${flagName} wymaga wartosci.`);
  }
  return next;
}

export function resolveDatabaseUrl(envPath, { explicitUrl = "", docker = false } = {}) {
  if (explicitUrl && explicitUrl.trim() !== "") return explicitUrl.trim();
  if (docker) return DOCKER_DATABASE_URL;
  const configured = resolveConfigValue(envPath, "DATABASE_URL", "");
  if (configured !== "") return configured;
  const pgPort = parsePort(
    resolveConfigValue(envPath, "EMBEDDED_PG_PORT", "5439"),
    "EMBEDDED_PG_PORT"
  );
  return `postgres://postgres:kursingo_dev_password@127.0.0.1:${pgPort}/kursingo_dev`;
}

export async function resolveActiveDatabaseUrl(envPath, { explicitUrl = "", docker = false } = {}) {
  if (explicitUrl && explicitUrl.trim() !== "") return explicitUrl.trim();
  if (docker) return DOCKER_DATABASE_URL;
  const configured = resolveConfigValue(envPath, "DATABASE_URL", "");
  if (configured !== "") return configured;
  const pgPort = parsePort(
    resolveConfigValue(envPath, "EMBEDDED_PG_PORT", "5439"),
    "EMBEDDED_PG_PORT"
  );
  if (await isPortListening(pgPort, "127.0.0.1")) {
    return `postgres://postgres:kursingo_dev_password@127.0.0.1:${pgPort}/kursingo_dev`;
  }
  if (await isPortListening(5432, "127.0.0.1")) {
    return DOCKER_DATABASE_URL;
  }
  return `postgres://postgres:kursingo_dev_password@127.0.0.1:${pgPort}/kursingo_dev`;
}

export function findCachedBinary(cacheDir, baseName) {
  if (!fs.existsSync(cacheDir)) return null;
  const targetName = isWindows ? `${baseName}.exe` : baseName;
  const stack = [cacheDir];
  const matches = [];
  while (stack.length > 0) {
    const current = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile() && entry.name.toLowerCase() === targetName.toLowerCase()) {
        if (!isWindows) {
          try {
            const stat = fs.statSync(fullPath);
            if ((stat.mode & 0o111) === 0) continue;
          } catch {
            continue;
          }
        }
        matches.push(fullPath);
      }
    }
  }
  if (matches.length === 0) return null;
  // Prefer `<version>/bin/<binary>` when multiple files share a name.
  const inBin = matches.find((p) => path.basename(path.dirname(p)).toLowerCase() === "bin");
  return inBin || matches[0];
}

export function findCommandOnPath(commandName, extraDirs = []) {
  const pathEnv = process.env.PATH || process.env.Path || "";
  const dirs = [
    ...extraDirs,
    ...pathEnv
      .split(path.delimiter)
      .map((d) => d.trim().replace(/^"(.*)"$/, "$1"))
      .filter(Boolean),
  ];
  const extensions = isWindows
    ? (process.env.PATHEXT || ".COM;.EXE;.BAT;.CMD")
        .split(";")
        .filter(Boolean)
        .map((e) => e.toLowerCase())
    : [""];

  const hasExt = path.extname(commandName) !== "";
  for (const dir of dirs) {
    const candidates = hasExt
      ? [path.join(dir, commandName)]
      : extensions.map((ext) => path.join(dir, `${commandName}${ext}`));
    for (const candidate of candidates) {
      try {
        const stat = fs.statSync(candidate);
        if (!stat.isFile()) continue;
        if (!isWindows && (stat.mode & 0o111) === 0) continue;
        return candidate;
      } catch {
        // ignore missing candidate
      }
    }
  }
  return null;
}

export function findCargoExecutable() {
  const cargoBin = path.join(os.homedir(), ".cargo", "bin");
  return findCommandOnPath("cargo", [cargoBin]);
}

export function findPsqlExecutable() {
  const cached = findCachedBinary(path.join(repoRoot, ".data", "pg-cache"), "psql");
  if (cached) return cached;
  return findCommandOnPath("psql");
}

export function findPgCtlExecutable() {
  return findCachedBinary(path.join(repoRoot, ".data", "pg-cache"), "pg_ctl");
}

export function buildPgProcessEnv(pgExe) {
  const env = { ...process.env };
  if (isWindows || !pgExe) return env;
  const pgLibDir = path.resolve(path.dirname(pgExe), "..", "lib");
  if (!fs.existsSync(pgLibDir)) return env;
  const varName = process.platform === "darwin" ? "DYLD_LIBRARY_PATH" : "LD_LIBRARY_PATH";
  env[varName] = env[varName] ? `${pgLibDir}${path.delimiter}${env[varName]}` : pgLibDir;
  return env;
}

function buildPgConnectionEnv(pgExe, databaseUrl) {
  const env = buildPgProcessEnv(pgExe);
  const parsed = new URL(databaseUrl);
  if (parsed.hostname) env.PGHOST = parsed.hostname;
  if (parsed.port) env.PGPORT = parsed.port;
  if (parsed.username) env.PGUSER = decodeURIComponent(parsed.username);
  if (parsed.password) env.PGPASSWORD = decodeURIComponent(parsed.password);
  const dbName = parsed.pathname.replace(/^\/+/, "");
  if (dbName) env.PGDATABASE = decodeURIComponent(dbName);
  const sslMode = parsed.searchParams.get("sslmode");
  if (sslMode) env.PGSSLMODE = sslMode;
  return env;
}

export function runPsqlScript(psqlExe, databaseUrl, sqlContent, _tmpFilePrefix, { quiet = false } = {}) {
  return spawnSync(psqlExe, ["-v", "ON_ERROR_STOP=1", "-f", "-"], {
    cwd: repoRoot,
    env: buildPgConnectionEnv(psqlExe, databaseUrl),
    input: sqlContent,
    stdio: quiet ? ["pipe", "pipe", "pipe"] : ["pipe", "inherit", "inherit"],
    encoding: "utf8",
  });
}

export function isPortListening(port, host = "127.0.0.1") {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: normalizeLocalHost(host), port });
    const done = (result) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(500);
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false));
    socket.once("error", () => done(false));
  });
}

export function runNpmSync(args, options = {}) {
  if (isWindows) {
    return spawnSync(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", "npm", ...args], {
      stdio: "inherit",
      ...options,
    });
  }
  return spawnSync("npm", args, {
    stdio: "inherit",
    ...options,
  });
}

export function spawnNpm(args, options = {}) {
  if (isWindows) {
    return spawn(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", "npm", ...args], {
      stdio: "inherit",
      ...options,
    });
  }
  return spawn("npm", args, {
    stdio: "inherit",
    detached: true,
    ...options,
  });
}
