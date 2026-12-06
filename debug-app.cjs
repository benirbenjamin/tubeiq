const fs = require("fs");
const log = (m) => fs.appendFileSync("debug.txt", m + "\n");
fs.writeFileSync("debug.txt", "");
try {
  const express = require("express");
  log("express");
  const helmet = require("helmet");
  log("helmet");
  const cors = require("cors");
  log("cors");
  const cookieParser = require("cookie-parser");
  log("cookieParser");
  const pinoHttp = require("pino-http");
  log("pinoHttp");
  const { logger } = require("./backend/dist/lib/logger.js");
  log("logger");
  const { apiLimiter } = require("./backend/dist/middleware/rateLimit.js");
  log("rateLimit");
  const { csrfGuard, loadSession } = require("./backend/dist/middleware/auth.js");
  log("auth-mw");
  const { corsOrigins } = require("./backend/dist/config/env.js");
  log("env corsOrigins=" + JSON.stringify(corsOrigins));

  const app = express();
  log("app-created");
  app.use(helmet());
  log("helmet-used");
  app.use(cors({ origin: (o, cb) => cb(null, true), credentials: true }));
  log("cors-used");
  app.use(express.json());
  log("json-used");
  app.use(cookieParser());
  log("cookie-used");
  app.use(pinoHttp({ logger }));
  log("pino-used");
  app.use("/api", apiLimiter);
  log("limiter-used");
  app.use("/api", csrfGuard, loadSession);
  log("session-used");
  log("DONE");
} catch (e) {
  log("ERR " + (e && e.stack ? e.stack : String(e)));
}
process.exit(0);
