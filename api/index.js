// Vercel serverless entrypoint (single function).
// All /api/* requests are rewritten here by vercel.json. The Express app
// handles routes under /api/*.
const { createApp } = require("../backend/dist/app.js");

const app = createApp();

module.exports = (req, res) => {
  try {
    // Recover the original path if the platform passes only the function path.
    const candidates = [
      req.headers["x-forwarded-uri"],
      req.headers["x-original-url"],
      req.headers["x-vercel-original-path"],
    ];
    const original = candidates.find((v) => typeof v === "string" && v.startsWith("/api/"));
    const qs = req.url && req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : "";
    if (original) {
      req.url = original + (original.includes("?") ? "" : qs);
    } else if (req.query && Array.isArray(req.query.route) && req.query.route.length) {
      req.url = "/api/" + req.query.route.join("/") + qs;
    }
  } catch {
    /* fall back to req.url as-is */
  }
  return app(req, res);
};
