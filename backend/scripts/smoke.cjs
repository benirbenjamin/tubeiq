const fs = require("fs");
const path = require("path");
const out = path.join(__dirname, "smoke.txt");
fs.writeFileSync(out, "start\n");
const mods = [
  "../dist/config/env.js",
  "../dist/lib/prisma.js",
  "../dist/services/youtube.js",
  "../dist/services/openai.js",
  "../dist/workers/queues.js",
  "../dist/app.js",
];
for (const m of mods) {
  fs.appendFileSync(out, "before " + m + "\n");
  try {
    require(m);
    fs.appendFileSync(out, "after " + m + "\n");
  } catch (e) {
    fs.appendFileSync(out, "ERROR " + m + " " + (e && e.message) + "\n");
  }
}
fs.appendFileSync(out, "done\n");
process.exit(0);
