// Helpers for cleaning YouTube tag lists. Blocks UI/instructional strings so
// labels like "Add tags" can never end up stored as real tags.
const BLOCKED_TAG_PHRASES = new Set([
  "add tags",
  "add tag",
  "addtags",
  "addtags",
  "apply tags",
  "apply tag",
  "suggested tags",
  "suggested tag",
  "tags",
  "tag",
  "keywords",
  "keyword",
  "add",
  "apply",
  "generate",
  "use",
  "save",
]);

export function isBlockedTag(tag: string): boolean {
  const key = tag.trim().toLowerCase().replace(/\s+/g, " ");
  if (!key) return true;
  if (BLOCKED_TAG_PHRASES.has(key)) return true;
  if (/^(add|apply|use|load)\s+tags?$/i.test(key)) return true;
  return false;
}

export function sanitizeTags(input: string[] | null | undefined, max = 15): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of input ?? []) {
    const tag = String(raw ?? "")
      .replace(/,/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!tag || tag.length > 30) continue;
    if (isBlockedTag(tag)) continue;
    if (/[<>]/.test(tag)) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= max) break;
  }
  return out;
}
