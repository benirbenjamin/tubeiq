const fs = require("fs");
const path = require("path");
const out = path.join(__dirname, "smoke-all.txt");
fs.writeFileSync(out, "start\n");
const mods = [
  "config/env", "lib/prisma", "lib/logger", "lib/redis", "lib/crypto",
  "middleware/auth", "middleware/validate", "middleware/error", "middleware/rateLimit",
  "services/audit", "services/credits", "services/email", "services/openai",
  "services/scoring", "services/session", "services/sync", "services/youtube",
  "workers/queues",
  "routes/auth", "routes/youtube", "routes/channels", "routes/videos", "routes/ai",
  "routes/thumbnails", "routes/optimization", "routes/analytics", "routes/competitors",
  "routes/content", "routes/billing", "routes/account", "routes/admin",
  "app",
];
for (const m of mods) {
  fs.appendFileSync(out, "before " + m + "\n");
  try {
    require("../dist/" + m + ".js");
    fs.appendFileSync(out, "after " + m + "\n");
  } catch (e) {
    fs.appendFileSync(out, "ERROR " + m + " " + (e && e.message) + "\n");
  }
}
fs.appendFileSync(out, "DONE\n");
process.exit(0);
