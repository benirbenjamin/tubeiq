/** Parses either comma/newline-separated keywords or YouTube's quoted format. */
export function parseKeywordList(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const quoted = [...trimmed.matchAll(/"([^"]+)"/g)].map((m) => m[1].trim()).filter(Boolean);
  const base =
    quoted.length >= 2
      ? quoted
      : trimmed
          .split(/[,\n;]+/)
          .map((s) => s.replace(/^["']|["']$/g, "").trim());
  const unique = Array.from(new Set(base.filter(Boolean)));
  const out: string[] = [];
  let length = 0;
  for (const keyword of unique) {
    const token = keyword.includes(" ") ? `"${keyword}"` : keyword;
    // YouTube channel keywords are limited to 500 characters total.
    if (length + token.length + 1 > 480) break;
    out.push(keyword);
    length += token.length + 1;
  }
  return out;
}
