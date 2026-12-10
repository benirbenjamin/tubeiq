/**
 * Applies pending Prisma migrations and seeds default data.
 * Runs during the Vercel build so the deployed app is ready with only env vars.
 *
 * Uses DIRECT_URL when provided (recommended for pooled providers such as
 * Neon/Supabase), otherwise falls back to DATABASE_URL.
 */
import { execSync } from "node:child_process";

const dbUrl =
  process.env.DIRECT_URL ||
  process.env.DATABASE_URL_UNPOOLED ||
  process.env.POSTGRES_URL_NON_POOLING ||
  process.env.DATABASE_URL;

if (!dbUrl) {
  console.error(
    "\n❌ DATABASE_URL is not set. Add your PostgreSQL connection string to the environment.\n",
  );
  process.exit(1);
}

const env = { ...process.env, DATABASE_URL: dbUrl };

function run(cmd) {
  console.log(`\n▸ ${cmd}`);
  execSync(cmd, { stdio: "inherit", env });
}

try {
  run("npm --workspace backend run db:deploy");
  run("npm --workspace backend run db:seed");
  console.log("\n✅ Database is ready.\n");
} catch (err) {
  console.error("\n❌ Database setup failed. Check DATABASE_URL and that the database is reachable.\n");
  process.exit(1);
}
