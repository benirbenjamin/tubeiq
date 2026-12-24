import { useEffect } from "react";

export const DEFAULT_KEYWORDS = [
  "TubeIQ",
  "vidIQ",
  "TubeBuddy",
  "vidIQ alternative",
  "TubeBuddy alternative",
  "YouTube SEO tool",
  "YouTube growth tool",
  "AI YouTube optimization",
  "YouTube keyword research",
  "YouTube tags generator",
  "YouTube title generator",
  "YouTube description generator",
  "YouTube thumbnail generator",
  "YouTube channel analysis",
  "YouTube competitor analysis",
  "YouTube analytics",
  "YouTube content calendar",
  "video SEO",
  "grow YouTube channel",
  "YouTube creator tools",
].join(", ");

export const ROBOTS_INDEX =
  "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1";
export const ROBOTS_NOINDEX = "noindex, nofollow";

export interface SeoOptions {
  title: string;
  description: string;
  /** Canonical path, e.g. "/" or "/about". Defaults to the current path. */
  path?: string;
  keywords?: string;
  noindex?: boolean;
  /** Path or absolute URL to the social preview image. */
  image?: string;
  jsonLd?: Record<string, unknown>;
}

function upsertMeta(attr: "name" | "property", key: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function upsertLink(rel: string, href: string) {
  let el = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!el) {
    el = document.createElement("link");
    el.setAttribute("rel", rel);
    document.head.appendChild(el);
  }
  el.setAttribute("href", href);
}

/**
 * Keeps document metadata (title, description, canonical, Open Graph, Twitter
 * cards, robots and JSON-LD structured data) in sync with the current page.
 */
export function useSeo(options: SeoOptions) {
  const jsonLd = options.jsonLd ? JSON.stringify(options.jsonLd) : "";

  useEffect(() => {
    if (typeof document === "undefined") return;

    const origin = window.location.origin;
    const path = options.path ?? window.location.pathname;
    const url = `${origin}${path}`;
    const image = options.image?.startsWith("http")
      ? options.image
      : `${origin}${options.image ?? "/og-image.png"}`;

    document.title = options.title;

    upsertMeta("name", "description", options.description);
    upsertMeta("name", "keywords", options.keywords ?? DEFAULT_KEYWORDS);
    upsertMeta("name", "robots", options.noindex ? ROBOTS_NOINDEX : ROBOTS_INDEX);
    upsertLink("canonical", url);

    upsertMeta("property", "og:title", options.title);
    upsertMeta("property", "og:description", options.description);
    upsertMeta("property", "og:type", "website");
    upsertMeta("property", "og:site_name", "TubeIQ");
    upsertMeta("property", "og:url", url);
    upsertMeta("property", "og:image", image);
    upsertMeta("property", "og:image:width", "1200");
    upsertMeta("property", "og:image:height", "630");
    upsertMeta("property", "og:locale", "en_US");

    upsertMeta("name", "twitter:card", "summary_large_image");
    upsertMeta("name", "twitter:title", options.title);
    upsertMeta("name", "twitter:description", options.description);
    upsertMeta("name", "twitter:image", image);

    document
      .querySelectorAll('script[data-tubeiq-seo="jsonld"]')
      .forEach((node) => node.remove());

    if (jsonLd) {
      const script = document.createElement("script");
      script.type = "application/ld+json";
      script.setAttribute("data-tubeiq-seo", "jsonld");
      script.textContent = jsonLd;
      document.head.appendChild(script);
    }
  }, [options.title, options.description, options.path, options.keywords, options.noindex, options.image, jsonLd]);
}
