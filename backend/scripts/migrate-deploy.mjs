/**
 * Applies pending Prisma migrations and seeds default data.
 * Runs during the Vercel build so the deployed app is ready with only env vars.
 *
 * Prisma Migrate uses a Postgres advisory lock, which can hang on pooled
 * connections (PgBouncer/Neon pooler). We therefore:
 *  - prefer DIRECT_URL / unpooled URLs,
 *  - derive the unpooled Neon URL from DATABASE_URL when needed,
 *  - disable the advisory lock when only a pooled URL is available,
 *  - retry transient connection timeouts (e.g. suspended Neon compute).
 */
import { execSync } from "node:child_process";

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "unknown-host";
  }
}

function isPooled(url) {
  return /-pooler\.|pgbouncer=true|pool_mode=transaction/i.test(url);
}

function deriveUnpooled(url) {
  try {
    const parsed = new URL(url);
    if (!parsed.hostname.includes("-pooler")) return null;
    parsed.hostname = parsed.hostname.replace("-pooler", "");
    parsed.searchParams.delete("pgbouncer");
    parsed.searchParams.delete("connection_limit");
    parsed.searchParams.delete("pool_timeout");
    if (!parsed.searchParams.has("connect_timeout")) {
      parsed.searchParams.set("connect_timeout", "20");
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function buildCandidates() {
  const list = [];
  const push = (label, url) => {
    if (typeof url === "string" && url.trim()) list.push({ label, url: url.trim() });
  };

  push("DIRECT_URL", process.env.DIRECT_URL);
  push("DATABASE_URL_UNPOOLED", process.env.DATABASE_URL_UNPOOLED);
  push("POSTGRES_URL_NON_POOLING", process.env.POSTGRES_URL_NON_POOLING);
  push("NEON_DATABASE_URL_UNPOOLED", process.env.NEON_DATABASE_URL_UNPOOLED);

  const pooled = process.env.DATABASE_URL;
  if (pooled) {
    const derived = deriveUnpooled(pooled);
    if (derived) push("derived unpooled (from DATABASE_URL)", derived);
  }
  push("POSTGRES_URL", process.env.POSTGRES_URL);
  push("DATABASE_URL", pooled);

  const seen = new Set();
  return list.filter((c) => {
    if (seen.has(c.url)) return false;
    seen.add(c.url);
    return true;
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function run(cmd, url, disableAdvisoryLock) {
  const env = { ...process.env, DATABASE_URL: url };
  if (disableAdvisoryLock) {
    env.PRISMA_SCHEMA_DISABLE_ADVISORY_LOCK = "1";
  }
  execSync(cmd, { stdio: "inherit", env });
}

const candidates = buildCandidates();
if (!candidates.length) {
  console.error(
    "\n❌ No database URL is set. Add DATABASE_URL (and DIRECT_URL or DATABASE_URL_UNPOOLED for migrations).\n",
  );
  process.exit(1);
}

let workingUrl = null;
let workingLabel = null;

for (const candidate of candidates) {
  const pooled = isPooled(candidate.url);
  for (let attempt = 1; attempt <= 2; attempt++) {
    console.log(
      `\n▸ Applying migrations via ${candidate.label} (${hostOf(candidate.url)})` +
        `${pooled ? " — pooled, advisory lock disabled" : ""}${attempt > 1 ? ` [attempt ${attempt}]` : ""}`,
    );
    try {
      run("npm --workspace backend run db:deploy", candidate.url, pooled);
      workingUrl = candidate.url;
      workingLabel = candidate.label;
      break;
    } catch {
      if (attempt < 2) {
        console.log("  Migration connection failed — retrying in 4s…");
        await sleep(4000);
      }
    }
  }
  if (workingUrl) break;
  console.log(`  ⚠ ${candidate.label} failed; trying next database URL…`);
}

if (!workingUrl) {
  console.error(
    "\n❌ Database migrations failed for all available URLs.\n" +
      "   For Neon, add DIRECT_URL or DATABASE_URL_UNPOOLED (unpooled connection string)\n" +
      "   in Vercel → Settings → Environment Variables, then redeploy.\n",
  );
  process.exit(1);
}

console.log(`\n✓ Migrations applied using ${workingLabel}`);

try {
  console.log("\n▸ Seeding default plans…");
  run("npm --workspace backend run db:seed", workingUrl, isPooled(workingUrl));
  console.log("\n✅ Database is ready.\n");
} catch {
  console.error("\n❌ Database migration succeeded but seeding failed. Check the logs above.\n");
  process.exit(1);
}
