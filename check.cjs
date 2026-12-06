const fs = require("fs");
try {
  const app = require("./api/[...route].js");
  fs.writeFileSync("check.txt", "OK handler=" + typeof app + " callable=" + (typeof app === "function") + "\n");
} catch (e) {
  fs.writeFileSync("check.txt", "ERR " + (e && e.stack ? e.stack : String(e)) + "\n");
}
process.exit(0);
