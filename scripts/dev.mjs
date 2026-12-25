#!/usr/bin/env node
/**
 * Cross-platform (Windows / Linux / macOS) dev launcher for Kursingo.
 *
 * Usage:
 *   node scripts/dev.mjs [--api-only | --web-only] [--release] [--build | --no-build] [--docker] [--in-memory]
 */
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import {
  buildPgProcessEnv,
  DOCKER_DATABASE_URL,
  envFilePath,
  findCargoExecutable,
  findCommandOnPath,
  findPgCtlExecutable,
  isPortListening,
  isWindows,
  normalizeLocalHost,
  parsePort,
  repoRoot,
  resolveConfigValue,
  runNpmSync,
  spawnNpm,
} from "./lib/env.mjs";

function parseArgs(argv) {
  const opts = {
    build: false,
    noBuild: false,
    release: false,
    docker: false,
    inMemory: false,
    apiOnly: false,
    webOnly: false,
  };

  for (const arg of argv) {
    switch (arg) {
      case "--build":
        opts.build = true;
        break;
      case "--no-build":
        opts.noBuild = true;
        break;
      case "--release":
        opts.release = true;
        break;
      case "--docker":
        opts.docker = true;
        break;
      case "--in-memory":
        opts.inMemory = true;
        break;
      case "--api-only":
        opts.apiOnly = true;
        break;
      case "--web-only":
        opts.webOnly = true;
        break;
      case "--help":
      case "-h":
        console.log(
          "Uzycie: node scripts/dev.mjs [--api-only | --web-only] [--release] [--build | --no-build] [--docker] [--in-memory]"
        );
        process.exit(0);
      default:
        throw new Error(`Nieznana flaga: ${arg}`);
    }
  }

  if (opts.apiOnly && opts.webOnly) {
    throw new Error(
      "Nie mozna uzyc --api-only i --web-only jednoczesnie. Bez flag uruchamiana jest calosc (API + strona)."
    );
  }
  if (opts.build && opts.noBuild) {
    throw new Error("Nie mozna uzyc --build i --no-build jednoczesnie.");
  }
  return opts;
}

function stopLocalEmbeddedPostgresIfRunning() {
  const pgDataDir = path.join(repoRoot, ".data", "postgres");
  const pgPidFile = path.join(pgDataDir, "postmaster.pid");
  if (!fs.existsSync(pgPidFile)) return;
  const pgCtl = findPgCtlExecutable();
  if (!pgCtl) return;
  spawnSync(pgCtl, ["stop", "-D", pgDataDir, "-m", "fast", "-w"], {
    cwd: repoRoot,
    env: buildPgProcessEnv(pgCtl),
    stdio: "ignore",
  });
}

function terminateChild(child, { processGroup = false } = {}) {
  if (!child || child.exitCode !== null || child.killed) return;
  if (isWindows && child.pid) {
    spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    try {
      if (processGroup && child.pid) {
        process.kill(-child.pid, "SIGTERM");
      } else {
        child.kill("SIGTERM");
      }
    } catch {
      try {
        child.kill("SIGTERM");
      } catch {
        // ignore if already exited
      }
    }
  }
}

function waitForExitWithTimeout(child, timeoutMs = 5000) {
  if (!child || child.exitCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.removeListener("exit", onExit);
      resolve();
    }, timeoutMs);
    const onExit = () => {
      clearTimeout(timer);
      resolve();
    };
    child.once("exit", onExit);
  });
}

function waitForExit(child) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null) {
      resolve(child?.exitCode ?? 0);
      return;
    }
    child.once("exit", (code, signal) => {
      if (typeof code === "number") resolve(code);
      else if (signal === "SIGINT") resolve(130);
      else if (signal === "SIGTERM") resolve(143);
      else resolve(0);
    });
  });
}

async function waitForHealth(apiHost, apiPort, apiProcess, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  const probeHost = normalizeLocalHost(apiHost);
  const url = `http://${probeHost}:${apiPort}/health`;
  while (Date.now() < deadline) {
    if (apiProcess.exitCode !== null) {
      throw new Error(
        `Proces kursingo-server zakonczyl sie przed osiagnieciem gotowosci (kod: ${apiProcess.exitCode}).`
      );
    }
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2000);
      const resp = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (resp.status === 200) return;
    } catch {
      // retry until deadline
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("API nie odpowiedzialo na /health w ciagu 90 sekund.");
}

async function isPortBusy(port, host = "127.0.0.1") {
  const normalized = normalizeLocalHost(host);
  if (await isPortListening(port, normalized)) return true;
  if (normalized !== "127.0.0.1" && (await isPortListening(port, "127.0.0.1"))) return true;
  return false;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  process.chdir(repoRoot);

  // 1. Create .env from .env.example on first run.
  const envExample = path.join(repoRoot, ".env.example");
  if (!fs.existsSync(envFilePath) && fs.existsSync(envExample)) {
    fs.copyFileSync(envExample, envFilePath);
    console.log("[kursingo] Utworzono .env na podstawie .env.example");
  }

  // 2. Resolve ports & origins.
  const apiHost = resolveConfigValue(envFilePath, "API_HOST", "127.0.0.1");
  const apiLocalHost = normalizeLocalHost(apiHost);
  const apiPort = parsePort(resolveConfigValue(envFilePath, "API_PORT", "8080"), "API_PORT");
  const webPort = parsePort(resolveConfigValue(envFilePath, "WEB_PORT", "3000"), "WEB_PORT");
  const apiOrigin = resolveConfigValue(
    envFilePath,
    "API_ORIGIN",
    `http://${apiLocalHost}:${apiPort}`
  );

  const runApi = !opts.webOnly;
  const runWeb = !opts.apiOnly;

  // 3. Guard against clobbering an already-running instance on the same port.
  if (runApi && (await isPortBusy(apiPort, apiHost))) {
    throw new Error(
      `Port API (${apiPort}) jest juz zajety. Zatrzymaj poprzedni proces kursingo-server albo ustaw inny API_PORT.`
    );
  }
  if (runWeb && (await isPortBusy(webPort, "127.0.0.1"))) {
    throw new Error(
      `Port strony (${webPort}) jest juz zajety. Zatrzymaj poprzedni proces Next.js albo ustaw inny WEB_PORT.`
    );
  }

  // 4. Prepare Web UI (when running full stack or --web-only).
  const webDir = path.join(repoRoot, "web");
  if (runWeb) {
    if (!findCommandOnPath("npm")) {
      throw new Error(
        "Nie znaleziono npm. Zainstaluj Node.js 22+ (https://nodejs.org) i uruchom ponownie."
      );
    }
    if (!fs.existsSync(webDir)) {
      throw new Error("Brak katalogu web/.");
    }

    const nodeModulesDir = path.join(webDir, "node_modules");
    const lockFile = path.join(webDir, "package-lock.json");
    const pkgFile = path.join(webDir, "package.json");
    const installedLock = path.join(nodeModulesDir, ".package-lock.json");

    const missingNodeModules = !fs.existsSync(nodeModulesDir);
    const depsOutdated =
      !missingNodeModules &&
      (!fs.existsSync(installedLock) ||
        (fs.existsSync(lockFile) &&
          fs.statSync(lockFile).mtimeMs > fs.statSync(installedLock).mtimeMs) ||
        (fs.existsSync(pkgFile) &&
          fs.statSync(pkgFile).mtimeMs > fs.statSync(installedLock).mtimeMs));

    if (opts.build || missingNodeModules || depsOutdated) {
      if (missingNodeModules && fs.existsSync(lockFile)) {
        console.log("[kursingo] Instalowanie zaleznosci frontendu (npm ci)...");
        const ci = runNpmSync(["ci"], { cwd: webDir });
        if (ci.status !== 0) {
          console.log("[kursingo] npm ci nie powiodlo sie - ponawiam przez npm install...");
          const inst = runNpmSync(["install"], { cwd: webDir });
          if (inst.status !== 0) {
            throw new Error(`npm install zakonczone bledem (kod wyjscia: ${inst.status}).`);
          }
        }
      } else {
        console.log("[kursingo] Aktualizowanie zaleznosci frontendu (npm install)...");
        const inst = runNpmSync(["install"], { cwd: webDir });
        if (inst.status !== 0) {
          throw new Error(`npm install zakonczone bledem (kod wyjscia: ${inst.status}).`);
        }
      }
    }

    if (opts.release) {
      const nextBuildId = path.join(webDir, ".next", "BUILD_ID");
      const needWebBuild = !opts.noBuild || !fs.existsSync(nextBuildId);
      if (needWebBuild) {
        console.log("[kursingo] Budowanie produkcyjne frontendu (next build)...");
        const webBuild = runNpmSync(["run", "build"], {
          cwd: webDir,
          env: { ...process.env, API_ORIGIN: apiOrigin },
        });
        if (webBuild.status !== 0) {
          throw new Error(`next build zakonczone bledem (kod wyjscia: ${webBuild.status}).`);
        }
      } else {
        console.log("[kursingo] Pominieto next build (--no-build, uzywam istniejacego .next).");
      }
    }
  }

  const webScript = opts.release ? "start" : "dev";
  const profileLabel = opts.release
    ? "RELEASE (cargo --release + next start)"
    : "DEV (cargo debug + next dev)";

  // 5. Web-only mode: run Next.js pointing at API_ORIGIN.
  if (opts.webOnly) {
    console.log("");
    console.log("[kursingo] Tryb:             TYLKO STRONA (Next.js)");
    console.log(`[kursingo] Profil:           ${opts.release ? "RELEASE (next start)" : "DEV (next dev)"}`);
    console.log(`[kursingo] Web UI (Next.js): http://127.0.0.1:${webPort}`);
    console.log(`[kursingo] Docelowe API:     ${apiOrigin}`);
    if (!(await isPortBusy(apiPort, apiHost)) && apiOrigin === `http://${apiHost}:${apiPort}`) {
      console.log(
        `[kursingo] Uwaga:            API nie nasluchuje jeszcze na porcie ${apiPort} (mozesz uruchomic je osobno: ${opts.release ? "just release-api" : "just api"}).`
      );
    }
    console.log("[kursingo] Zatrzymanie:      Ctrl+C");
    console.log("");

    const webChild = spawnNpm(
      ["run", webScript, "--", "--hostname", "127.0.0.1", "--port", String(webPort)],
      {
        cwd: webDir,
        env: { ...process.env, API_ORIGIN: apiOrigin },
      }
    );
    const onSignal = () => terminateChild(webChild, { processGroup: !isWindows });
    process.on("SIGINT", onSignal);
    process.on("SIGTERM", onSignal);
    const code = await waitForExit(webChild);
    process.exit(code);
  }

  // 6. Resolve database mode for API (external DATABASE_URL > --docker > --in-memory > local PostgreSQL 17 in .data/).
  const childEnv = { ...process.env };
  let useEmbeddedDb = false;
  let dbMode = "";
  const embeddedPort = resolveConfigValue(envFilePath, "EMBEDDED_PG_PORT", "5439");

  if (opts.inMemory) {
    childEnv.DATABASE_URL = "";
    childEnv.ALLOW_IN_MEMORY_DB = "1";
    dbMode = "in-memory dev (jawna flaga --in-memory / ALLOW_IN_MEMORY_DB=1)";
  } else if (opts.docker) {
    console.log("[kursingo] Uruchamianie PostgreSQL przez Docker Compose...");
    const dc = spawnSync("docker", ["compose", "-f", "infra/docker-compose.yml", "up", "-d", "--wait"], {
      cwd: repoRoot,
      stdio: "inherit",
    });
    if (dc.error) {
      throw new Error(
        `Nie mozna uruchomic Dockera (${dc.error.message}). Zainstaluj Docker Desktop / Docker Engine i sprobuj ponownie.`
      );
    }
    if (dc.status !== 0) {
      throw new Error(`docker compose up zakonczone bledem (kod wyjscia: ${dc.status}).`);
    }
    childEnv.DATABASE_URL = DOCKER_DATABASE_URL;
    childEnv.DB_AUTO_MIGRATE = "true";
    dbMode = "PostgreSQL (Docker Compose, 127.0.0.1:5432)";
  } else {
    const configuredDbUrl = resolveConfigValue(envFilePath, "DATABASE_URL", "");
    if (configuredDbUrl !== "") {
      dbMode = "PostgreSQL (z DATABASE_URL)";
    } else {
      useEmbeddedDb = true;
      dbMode = `lokalny PostgreSQL 17 (.data/postgres, 127.0.0.1:${embeddedPort})`;
    }
  }

  // 7. Check Rust toolchain and build kursingo-server.
  const cargoExe = findCargoExecutable();
  if (!cargoExe) {
    throw new Error(
      "Nie znaleziono Rust/Cargo. Zainstaluj Rust 1.88+ (https://rustup.rs) i uruchom ponownie."
    );
  }

  const cargoProfileDir = opts.release ? "release" : "debug";
  const serverExe = path.join(
    repoRoot,
    "target",
    cargoProfileDir,
    isWindows ? "kursingo-server.exe" : "kursingo-server"
  );

  const cargoArgs = ["build", "--locked", "--package", "kursingo-server"];
  if (opts.release) {
    cargoArgs.push("--release");
  }
  if (useEmbeddedDb) {
    cargoArgs.push("--features", "embedded-db");
  }
  const needApiBuild = !opts.noBuild || !fs.existsSync(serverExe);
  if (needApiBuild) {
    const profileTag = opts.release ? "release" : "debug";
    const featureTag = useEmbeddedDb ? ", feature embedded-db" : "";
    console.log(
      `[kursingo] Sprawdzanie / budowanie serwera (kursingo-server, ${profileTag}${featureTag})...`
    );
    const cargoBuild = spawnSync(cargoExe, cargoArgs, { cwd: repoRoot, stdio: "inherit" });
    if (cargoBuild.status !== 0) {
      throw new Error(`cargo build zakonczone bledem (kod wyjscia: ${cargoBuild.status}).`);
    }
  } else {
    console.log(`[kursingo] Pominieto cargo build (--no-build, uzywam ${serverExe}).`);
  }

  const dataTmp = path.join(repoRoot, ".data", "tmp");
  const dataUploads = path.join(repoRoot, ".data", "uploads");
  fs.mkdirSync(dataTmp, { recursive: true });
  fs.mkdirSync(dataUploads, { recursive: true });

  childEnv.API_HOST = apiHost;
  childEnv.API_PORT = String(apiPort);
  childEnv.API_ORIGIN = apiOrigin;
  childEnv.TEMP = dataTmp;
  childEnv.TMP = dataTmp;
  childEnv.TMPDIR = dataTmp;

  // 8. API-only mode: run kursingo-server directly in foreground.
  if (opts.apiOnly) {
    console.log("");
    console.log("[kursingo] Tryb:             TYLKO API (Rust/Axum)");
    console.log(`[kursingo] Profil:           ${opts.release ? "RELEASE (cargo --release)" : "DEV (cargo debug)"}`);
    console.log(`[kursingo] API (Rust/Axum):  http://${apiHost}:${apiPort}`);
    console.log(`[kursingo] Tryb bazy:        ${dbMode}`);
    console.log("[kursingo] Zatrzymanie:      Ctrl+C");
    console.log("");

    const apiChild = spawn(serverExe, [], { cwd: repoRoot, env: childEnv, stdio: "inherit" });
    const onSignal = () => terminateChild(apiChild);
    process.on("SIGINT", onSignal);
    process.on("SIGTERM", onSignal);

    try {
      const code = await waitForExit(apiChild);
      process.exitCode = code;
    } finally {
      if (useEmbeddedDb) stopLocalEmbeddedPostgresIfRunning();
    }
    return;
  }

  // 9. Full-stack mode: start Rust API in background, wait for /health, then run Next.js in foreground.
  console.log(`[kursingo] Uruchamianie API (Rust/Axum) na http://${apiHost}:${apiPort} ...`);
  const apiChild = spawn(serverExe, [], { cwd: repoRoot, env: childEnv, stdio: "inherit" });
  let webChild = null;
  let cleanupPromise = null;

  const cleanup = () => {
    if (cleanupPromise) return cleanupPromise;
    cleanupPromise = (async () => {
      if (webChild) terminateChild(webChild, { processGroup: !isWindows });
      if (apiChild && apiChild.exitCode === null) {
        console.log("[kursingo] Zatrzymywanie API...");
        terminateChild(apiChild);
        await waitForExitWithTimeout(apiChild, 5000);
      }
      if (useEmbeddedDb) stopLocalEmbeddedPostgresIfRunning();
    })();
    return cleanupPromise;
  };

  process.on("SIGINT", () => {
    cleanup().finally(() => process.exit(130));
  });
  process.on("SIGTERM", () => {
    cleanup().finally(() => process.exit(143));
  });

  try {
    await waitForHealth(apiHost, apiPort, apiChild);

    console.log("");
    console.log("[kursingo] Tryb:             CALOSC (API + strona)");
    console.log(`[kursingo] Profil:           ${profileLabel}`);
    console.log(`[kursingo] Web UI (Next.js): http://127.0.0.1:${webPort}`);
    console.log(`[kursingo] API (Rust/Axum):  http://${apiLocalHost}:${apiPort}`);
    console.log(`[kursingo] Tryb bazy:        ${dbMode}`);
    console.log("[kursingo] Zatrzymanie:      Ctrl+C");
    console.log("");

    webChild = spawnNpm(
      ["run", webScript, "--", "--hostname", "127.0.0.1", "--port", String(webPort)],
      { cwd: webDir, env: childEnv }
    );
    const code = await waitForExit(webChild);
    process.exitCode = code;
  } finally {
    await cleanup();
  }
}

main().catch((err) => {
  console.error(`[kursingo] Blad: ${err.message}`);
  process.exit(1);
});
