// Vercel serverless entrypoint.
// Requires the compiled CommonJS backend and exports the Express app.
const { createApp } = require("../backend/dist/app.js");

const app = createApp();

module.exports = (req, res) => {
  // On Vercel the catch-all route provides path segments in req.query.route.
  // Normalize the URL so the same Express routes work regardless of how the
  // platform passes the path (with or without the /api prefix).
  try {
    const route = req.query && req.query.route;
    if (Array.isArray(route) && route.length) {
      const qs = req.url && req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : "";
      req.url = "/api/" + route.join("/") + qs;
    }
  } catch {
    /* fall back to req.url as-is */
  }
  return app(req, res);
};
