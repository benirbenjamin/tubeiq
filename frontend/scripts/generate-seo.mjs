// Generates public/robots.txt and public/sitemap.xml for the deployed site.
// The domain is resolved from SITE_URL, APP_URL or Vercel's build-time URL.
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const publicDir = resolve(scriptDir, "../public");

function resolveSiteUrl() {
  const candidates = [
    process.env.SITE_URL,
    process.env.APP_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL &&
      `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`,
    process.env.VERCEL_URL && `https://${process.env.VERCEL_URL}`,
    "https://tubeiq.app",
  ];
  const raw = candidates.find((value) => typeof value === "string" && value.trim());
  let url = raw.trim();
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  return url.replace(/\/+$/, "");
}

const siteUrl = resolveSiteUrl();
const lastmod = new Date().toISOString().slice(0, 10);

const pages = [
  { path: "/", changefreq: "weekly", priority: "1.0" },
  { path: "/about", changefreq: "monthly", priority: "0.7" },
  { path: "/privacy", changefreq: "yearly", priority: "0.4" },
  { path: "/terms", changefreq: "yearly", priority: "0.3" },
  { path: "/disclaimer", changefreq: "yearly", priority: "0.3" },
];

const sitemapEntries = pages
  .map(
    (page) =>
      `  <url>\n    <loc>${siteUrl}${page.path}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>${page.changefreq}</changefreq>\n    <priority>${page.priority}</priority>\n  </url>`,
  )
  .join("\n");

const sitemap =
  `<?xml version="1.0" encoding="UTF-8"?>\n` +
  `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
  `${sitemapEntries}\n` +
  `</urlset>\n`;

const robots = [
  `# robots.txt for ${siteUrl}`,
  "User-agent: *",
  "Allow: /",
  "",
  "# Private application and API routes",
  "Disallow: /api/",
  "Disallow: /dashboard",
  "Disallow: /analyzer",
  "Disallow: /videos",
  "Disallow: /audit",
  "Disallow: /comments",
  "Disallow: /seo",
  "Disallow: /feed",
  "Disallow: /thumbnails",
  "Disallow: /ideas",
  "Disallow: /calendar",
  "Disallow: /competitors",
  "Disallow: /optimization",
  "Disallow: /analytics",
  "Disallow: /channels",
  "Disallow: /channel-settings",
  "Disallow: /subscription",
  "Disallow: /settings",
  "Disallow: /notifications",
  "Disallow: /help",
  "Disallow: /admin",
  "Disallow: /onboarding",
  "Disallow: /login",
  "Disallow: /register",
  "Disallow: /verify",
  "Disallow: /forgot-password",
  "Disallow: /reset-password",
  "",
  `Sitemap: ${siteUrl}/sitemap.xml`,
  "",
].join("\n");

await mkdir(publicDir, { recursive: true });
await writeFile(resolve(publicDir, "robots.txt"), robots, "utf8");
await writeFile(resolve(publicDir, "sitemap.xml"), sitemap, "utf8");

console.log(`[seo] Generated robots.txt and sitemap.xml for ${siteUrl}`);
