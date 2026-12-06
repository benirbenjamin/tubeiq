// Vercel serverless entrypoint.
// Requires the compiled CommonJS backend and exports the Express app.
// Vercel routes every /api/* request here (see vercel.json).
const { createApp } = require("../backend/dist/app.js");

module.exports = createApp();
