const fs = require("fs");
fs.writeFileSync("check2.txt", "start\n");
try {
  const { createApp } = require("./backend/dist/app.js");
  fs.appendFileSync("check2.txt", "required app.js\n");
  const app = createApp();
  fs.appendFileSync("check2.txt", "created app type=" + typeof app + "\n");
} catch (e) {
  fs.appendFileSync("check2.txt", "ERR " + (e && e.stack ? e.stack : String(e)) + "\n");
}
process.exit(0);
