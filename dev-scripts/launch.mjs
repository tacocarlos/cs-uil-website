#!/usr/bin/env node
/**
 * Starts everything needed to test the site locally: the database (unless
 * .env points at one), the LSP gateway, and the Next dev server.
 *
 *   npm run launch                  # everything
 *   npm run launch -- --no-gateway  # use .env's LSP_GATEWAY_* instead
 *   npm run launch -- --env-file=.env.local-db   # another settings file
 *
 * Settings come from .env first; a setting that .env doesn't have (or leaves
 * empty) gets a local default. Values inherited from your shell are ignored
 * for these settings, so a stray DATABASE_URL in the shell can't point a
 * local run at another database.
 *
 * The one exception is the gateway: the launched local gateway always
 * replaces .env's LSP_GATEWAY_URL and LSP_GATEWAY_SECRET (a deployed gateway
 * rejects localhost pages and calls back to the deployed website). Pass
 * --no-gateway to keep .env's.
 *
 * Judge0 isn't started (it needs privileged containers); JUDGE_URL must be
 * in .env. Ctrl+C stops everything; the local database keeps its data in a
 * Docker volume.
 */
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { parseEnv } from "node:util";

const argv = process.argv.slice(2);
const args = new Set(argv);
if (args.has("--help") || args.has("-h")) {
    console.log(
        "Usage: npm run launch [-- --no-gateway] [--env-file=<path>]\nSee dev-scripts/launch.mjs for details.",
    );
    process.exit(0);
}
const envFile =
    argv
        .find((a) => a.startsWith("--env-file="))
        ?.slice("--env-file=".length) ?? ".env";
const runGateway = !args.has("--no-gateway");

const DB_CONTAINER = "uil-launch-postgres";
const DB_VOLUME = "uil-launch-postgres";
const DB_PORT = 55432;
const GATEWAY_CONTAINER = "uil-launch-gateway";
const GATEWAY_IMAGE = "lsp-gateway:local";
const GATEWAY_PORT = 3100;

// ---- Settings -------------------------------------------------------------

const fileEnv = existsSync(envFile)
    ? parseEnv(readFileSync(envFile, "utf8"))
    : {};
const fromFile = (key) => (fileEnv[key] ? fileEnv[key] : undefined);

// .env beats the shell. Empty .env values count as unset.
const env = { ...process.env };
for (const [key, value] of Object.entries(fileEnv)) {
    if (value) env[key] = value;
}

const sources = [];
/** Uses .env's value if it has one, otherwise `value`. */
function setting(key, value, { secret = false } = {}) {
    const fromDotEnv = fromFile(key);
    if (fromDotEnv === undefined) env[key] = value;
    sources.push({
        key,
        source: fromDotEnv === undefined ? "default" : ".env",
        shown: secret ? "(hidden)" : env[key],
    });
}
/** Always `value`, whatever .env says. */
function override(key, value, { secret = false } = {}) {
    env[key] = value;
    sources.push({
        key,
        source:
            fromFile(key) === undefined ? "launch" : "launch (replaces .env)",
        shown: secret ? "(hidden)" : value,
    });
}

const hasDocker =
    spawnSync("docker", ["info"], { stdio: "ignore" }).status === 0;
const localDb = fromFile("DATABASE_URL") === undefined;

setting(
    "DATABASE_URL",
    `postgres://postgres:postgres@localhost:${DB_PORT}/uil`,
);
if (localDb) setting("DEV_LOGIN_DATABASE_HOSTS", `localhost:${DB_PORT}`);
setting("BASE_URL", "http://localhost:3000");
setting("BETTER_AUTH_URL", env.BASE_URL);
setting(
    "BETTER_AUTH_SECRET",
    "local-development-only-secret-not-for-production",
    {
        secret: true,
    },
);
if (runGateway) {
    override("LSP_GATEWAY_URL", `ws://localhost:${GATEWAY_PORT}`);
    override("LSP_GATEWAY_SECRET", randomBytes(32).toString("base64url"), {
        secret: true,
    });
}

const baseUrl = new URL(env.BASE_URL);
const webPort = Number(
    baseUrl.port || (baseUrl.protocol === "https:" ? 443 : 80),
);

const problems = [];
if (!env.JUDGE_URL || !fromFile("JUDGE_URL")) {
    problems.push("JUDGE_URL must be set in .env (Judge0 isn't run locally).");
}
if (localDb && !hasDocker) {
    problems.push(
        "No DATABASE_URL in .env, and Docker isn't running to start a local database.",
    );
}
if (problems.length > 0) {
    for (const problem of problems) console.error(`launch: ${problem}`);
    process.exit(1);
}

function describeDatabase(url) {
    try {
        const u = new URL(url);
        return `${u.hostname}:${u.port || 5432}${u.pathname}`;
    } catch {
        return "(unparseable)";
    }
}

console.log("\nSettings:");
for (const { key, source, shown } of sources) {
    const value = key === "DATABASE_URL" ? describeDatabase(shown) : shown;
    console.log(`  ${key.padEnd(25)} ${source.padEnd(22)} ${value}`);
}
console.log();

// ---- Processes ------------------------------------------------------------

const COLORS = { db: 36, gateway: 35, web: 32 };
const children = [];
let stopping = false;

function prefix(name, stream, out) {
    const tag = `\x1b[${COLORS[name] ?? 37}m[${name}]\x1b[0m `;
    createInterface({ input: stream }).on("line", (line) =>
        out.write(`${tag}${line}\n`),
    );
}

function start(name, command, commandArgs, options = {}) {
    const child = spawn(command, commandArgs, {
        env,
        stdio: ["ignore", "pipe", "pipe"],
        ...options,
    });
    prefix(name, child.stdout, process.stdout);
    prefix(name, child.stderr, process.stderr);
    child.on("exit", (code, signal) => {
        if (stopping) return;
        console.error(
            `\nlaunch: ${name} exited (${signal ?? `code ${code}`}); stopping everything.`,
        );
        void stop(1);
    });
    children.push({ name, child });
    return child;
}

function docker(dockerArgs, options = {}) {
    return spawnSync("docker", dockerArgs, { env, ...options });
}

function containerRunning(name) {
    const result = docker(["ps", "-q", "--filter", `name=^${name}$`], {
        encoding: "utf8",
    });
    return result.stdout.trim() !== "";
}

async function stop(exitCode = 0) {
    if (stopping) return;
    stopping = true;
    console.log("\nlaunch: stopping...");
    for (const { name, child } of children) {
        if (name !== "gateway" && child.exitCode === null) child.kill("SIGINT");
    }
    // docker stop sends SIGTERM, so the gateway saves its rooms first.
    if (runGateway && hasDocker && containerRunning(GATEWAY_CONTAINER)) {
        docker(["stop", "-t", "10", GATEWAY_CONTAINER], { stdio: "ignore" });
    }
    if (localDb && containerRunning(DB_CONTAINER)) {
        docker(["stop", DB_CONTAINER], { stdio: "ignore" });
    }
    for (const { child } of children) {
        if (child.exitCode === null) child.kill("SIGTERM");
    }
    process.exit(exitCode);
}
process.on("SIGINT", () => void stop(0));
process.on("SIGTERM", () => void stop(0));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---- Database ---------------------------------------------------------------

if (localDb) {
    if (!containerRunning(DB_CONTAINER)) {
        console.log(`launch: starting Postgres on localhost:${DB_PORT}`);
        const run = docker(
            [
                "run",
                "-d",
                "--rm",
                "--name",
                DB_CONTAINER,
                "-p",
                `127.0.0.1:${DB_PORT}:5432`,
                "-e",
                "POSTGRES_PASSWORD=postgres",
                "-e",
                "POSTGRES_DB=uil",
                "-v",
                `${DB_VOLUME}:/var/lib/postgresql/data`,
                "postgres:17-alpine",
            ],
            { stdio: ["ignore", "ignore", "inherit"] },
        );
        if (run.status !== 0) {
            console.error("launch: couldn't start Postgres.");
            process.exit(1);
        }
    }
    // Over TCP: during first-time setup Postgres only listens on its socket.
    let ready = false;
    for (let i = 0; i < 60 && !ready; i++) {
        ready =
            docker(
                [
                    "exec",
                    DB_CONTAINER,
                    "pg_isready",
                    "-h",
                    "127.0.0.1",
                    "-U",
                    "postgres",
                ],
                {
                    stdio: "ignore",
                },
            ).status === 0;
        if (!ready) await sleep(500);
    }
    if (!ready) {
        console.error("launch: Postgres didn't become ready.");
        await stop(1);
    }
    console.log("launch: applying migrations to the local database");
    const migrate = spawnSync("npx", ["drizzle-kit", "migrate"], {
        env,
        stdio: "inherit",
    });
    // drizzle-kit's spinner doesn't end its line.
    console.log();
    if (migrate.status !== 0) {
        console.error("launch: migrations failed.");
        await stop(1);
    }
} else {
    console.log(
        `launch: using .env's database (${describeDatabase(env.DATABASE_URL)}); not migrating it`,
    );
}

// ---- Gateway ----------------------------------------------------------------

if (runGateway) {
    // The gateway reaches the website through the host from inside Docker.
    const websiteForGateway = new URL(env.BASE_URL);
    if (["localhost", "127.0.0.1"].includes(websiteForGateway.hostname)) {
        websiteForGateway.hostname = hasDocker
            ? "host.docker.internal"
            : "localhost";
    }
    const gatewayEnv = {
        ALLOWED_ORIGINS: baseUrl.origin,
        WEBSITE_URL: websiteForGateway.origin,
    };
    Object.assign(env, gatewayEnv);

    if (hasDocker) {
        console.log(
            "launch: building the gateway image (the first build takes several minutes)",
        );
        const build = docker(
            ["build", "-q", "-t", GATEWAY_IMAGE, "lsp-gateway"],
            {
                stdio: ["ignore", "ignore", "inherit"],
            },
        );
        if (build.status !== 0) {
            console.error("launch: the gateway image didn't build.");
            await stop(1);
        }
        if (containerRunning(GATEWAY_CONTAINER)) {
            docker(["stop", GATEWAY_CONTAINER], { stdio: "ignore" });
        }
        start("gateway", "docker", [
            "run",
            "--rm",
            "--name",
            GATEWAY_CONTAINER,
            "-p",
            `127.0.0.1:${GATEWAY_PORT}:3100`,
            "--add-host=host.docker.internal:host-gateway",
            // Values come from this process's environment, so the secret
            // isn't on the command line.
            "-e",
            "LSP_GATEWAY_SECRET",
            "-e",
            "ALLOWED_ORIGINS",
            "-e",
            "WEBSITE_URL",
            GATEWAY_IMAGE,
        ]);
    } else {
        console.warn(
            "launch: Docker isn't running, so the gateway runs under Bun; only language servers installed on this machine will work.",
        );
        if (!existsSync("lsp-gateway/node_modules")) {
            spawnSync("bun", ["install", "--cwd", "lsp-gateway"], {
                stdio: "inherit",
            });
        }
        start("gateway", "bun", ["src/index.ts"], {
            cwd: "lsp-gateway",
            env: { ...env, PORT: String(GATEWAY_PORT) },
        });
    }
}

// ---- Website ----------------------------------------------------------------

start("web", "npx", ["next", "dev", "--turbo", "-p", String(webPort)]);
console.log(`launch: website on ${baseUrl.origin} (Ctrl+C stops everything)\n`);
