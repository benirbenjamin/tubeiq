// Deterministic content quality, SEO scoring and monetization-risk analysis.
// These checks are transparent and computed only from the user's stored data;
// the AI audit adds qualitative depth on top of these signals.

export type Severity = "low" | "medium" | "high" | "critical";

export interface AuditIssue {
  code: string;
  severity: Severity;
  message: string;
  fix: string;
  videoId?: string;
}

export interface ScorePart {
  key: string;
  label: string;
  score: number;
  max: number;
  note: string;
}

export interface DescriptionScore {
  score: number;
  breakdown: ScorePart[];
  issues: AuditIssue[];
  suggestions: string[];
  stats: {
    characters: number;
    words: number;
    sentences: number;
    hashtags: string[];
    links: number;
    timestamps: number;
  };
}

export interface TextAnalysis {
  issues: AuditIssue[];
  unusualCharacterCount: number;
  emojiCount: number;
  allCapsRatio: number;
  repeatedWordRatio: number;
  linkCount: number;
  contactInfo: boolean;
}

const STOPWORDS = new Set([
  "this", "that", "with", "from", "have", "your", "about", "into", "they", "them", "then", "than",
  "will", "would", "could", "should", "there", "their", "what", "when", "where", "which", "while",
  "also", "just", "more", "very", "some", "only", "over", "like", "make", "made", "been", "were",
  "here", "video", "youtube", "channel", "subscribe", "watch", "please", "today", "using", "used",
]);

const REUSED_CONTENT_PATTERNS = [
  /\bcompilations?\b/i,
  /\bre-?uploads?\b/i,
  /\breposted\b/i,
  /\bfull (movie|episode|film|show)\b/i,
  /\btv (show|series|episode)\b/i,
  /\b(best of|top \d+)\b/i,
  /\bhighlights?\b/i,
  /\bclips? compilation\b/i,
  /\breaction\b/i,
  /\btiktok\b/i,
  /\binstagram\b/i,
  /\breels?\b/i,
  /\bmovie recap\b/i,
  /\bno commentary\b/i,
];

const SUSPICIOUS_CONTENT_CATEGORIES: Array<{
  category: string;
  pattern: RegExp;
  severity: Severity;
  explanation: string;
  action: string;
}> = [
  {
    category: "Compilation or re-upload",
    pattern: /\b(compilation|compilations|re-?upload|reposted|best of|top \d+|full video|full movie|full episode)\b/i,
    severity: "high",
    explanation:
      "Titles/descriptions suggest compilations or re-uploaded content. YouTube's reused-content policy requires original, transformative value.",
    action: "Remove reposted/compilation uploads or add clear original commentary, editing and analysis you own.",
  },
  {
    category: "Movie, TV or third-party footage",
    pattern: /\b(movie|movies|film|tv show|tv series|series|episode|cartoon|anime episode|trailer)\b/i,
    severity: "high",
    explanation:
      "Mentions third-party movie/TV/series footage, which can trigger copyright and reused-content issues unless licensed or clearly transformative.",
    action: "Only use licensed footage or add substantial original review/commentary and verify rights.",
  },
  {
    category: "Clips, highlights or reaction content",
    pattern: /\b(clips?|highlights?|reaction|reacts?|no commentary)\b/i,
    severity: "medium",
    explanation:
      "Clip/highlight/reaction formats are reviewed for reused content unless they include meaningful original commentary or transformation.",
    action: "Add on-camera/voice commentary, editing and analysis; avoid uploading unedited third-party clips.",
  },
  {
    category: "Music or audio licensing risk",
    pattern: /\b(music|song|songs|lyrics|remix|beat|instrumental|karaoke|audio)\b/i,
    severity: "medium",
    explanation:
      "Music-heavy content may need licensed or original audio. Copyright claims can affect monetization.",
    action: "Use YouTube Audio Library, licensed music or your own original audio and keep license records.",
  },
  {
    category: "Reposted social media content",
    pattern: /\b(tiktok|instagram|reels?|facebook video|twitter video|x video)\b/i,
    severity: "medium",
    explanation:
      "Content reposted from other platforms is a common reused-content signal.",
    action: "Only upload your own videos or clearly transformative compilations with permission.",
  },
];

const SENSITIVE_TOPIC_PATTERN =
  /\b(drugs?|cocaine|meth|porn|xxx|nude|naked|gambling|casino|betting|weapon|gun|shoot|kill|murder|suicide|hack|hacking|scam|fraud|misleading|clickbait)\b/i;

function tokenSet(text: string | null | undefined): Set<string> {
  return new Set(
    normalizeForCompare(text)
      .split(" ")
      .filter((w) => w.length >= 3 && !STOPWORDS.has(w)),
  );
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let intersection = 0;
  for (const item of a) if (b.has(item)) intersection++;
  return intersection / (a.size + b.size - intersection);
}

function clamp(n: number, min = 0, max = 100) {
  return Math.max(min, Math.min(max, Math.round(n)));
}

function normalizeForCompare(text: string | null | undefined) {
  return (text ?? "")
    .toLowerCase()
    .normalize("NFKC")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function splitWords(text: string) {
  return (text.toLowerCase().match(/[a-z0-9']+/g) ?? []).filter(Boolean);
}

/** Detects unusual characters, spammy formatting and repeated text patterns. */
export function analyzeText(text: string | null | undefined): TextAnalysis {
  const raw = text ?? "";
  const issues: AuditIssue[] = [];
  const invisible = raw.match(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFFFD]/g);
  const unusualCharacterCount = invisible?.length ?? 0;
  if (unusualCharacterCount > 0) {
    issues.push({
      code: "unusual_characters",
      severity: unusualCharacterCount > 3 ? "high" : "medium",
      message: `Contains ${unusualCharacterCount} invisible or unusual control character${unusualCharacterCount === 1 ? "" : "s"}.`,
      fix: "Remove hidden/invisible characters and paste the text again as plain text.",
    });
  }

  const emojiCount = (raw.match(/\p{Extended_Pictographic}/gu) ?? []).length;
  if (emojiCount > 25) {
    issues.push({
      code: "emoji_spam",
      severity: "high",
      message: `Uses ${emojiCount} emoji — excessive emoji can look spammy to viewers and reviewers.`,
      fix: "Keep only a few relevant emojis (ideally 0–5).",
    });
  } else if (emojiCount > 12) {
    issues.push({
      code: "emoji_spam",
      severity: "medium",
      message: `Uses ${emojiCount} emoji, which may look promotional.`,
      fix: "Reduce emoji to a few meaningful ones.",
    });
  }

  const repeatedPunct = raw.match(/([!?$*#])\1{3,}/g);
  if (repeatedPunct) {
    issues.push({
      code: "repeated_punctuation",
      severity: "medium",
      message: `Repeated punctuation found (${repeatedPunct.slice(0, 3).join(", ")}).`,
      fix: "Use normal punctuation; avoid !!!, $$$ and similar spam patterns.",
    });
  }

  const words = splitWords(raw);
  const capsWords = words.filter((w) => w.length >= 4 && /^[A-Z0-9]+$/.test(w));
  const allCapsRatio = words.length ? capsWords.length / words.length : 0;
  if (capsWords.length >= 3 && allCapsRatio > 0.3) {
    issues.push({
      code: "all_caps",
      severity: "medium",
      message: `${Math.round(allCapsRatio * 100)}% of words are ALL CAPS.`,
      fix: "Use sentence case; all-caps text can look misleading or spammy.",
    });
  }

  const counts = new Map<string, number>();
  for (const w of words) {
    if (w.length < 4 || STOPWORDS.has(w)) continue;
    counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  const repeated = [...counts.entries()].filter(([, n]) => n >= 5).sort((a, b) => b[1] - a[1]);
  const repeatedWordRatio = words.length ? (repeated[0]?.[1] ?? 0) / words.length : 0;
  if (repeated.length && repeatedWordRatio > 0.05) {
    issues.push({
      code: "keyword_stuffing",
      severity: repeatedWordRatio > 0.09 ? "high" : "medium",
      message: `The word "${repeated[0][0]}" is repeated ${repeated[0][1]} times (${Math.round(repeatedWordRatio * 100)}% of the text).`,
      fix: "Write naturally and keep the main keyword in the title, first 1–2 lines and a few body mentions.",
    });
  }

  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 15);
  const seenLines = new Set<string>();
  const duplicateLines = lines.filter((l) => {
    const key = normalizeForCompare(l);
    if (key && seenLines.has(key)) return true;
    if (key) seenLines.add(key);
    return false;
  });
  if (duplicateLines.length >= 2) {
    issues.push({
      code: "duplicate_text",
      severity: "medium",
      message: `${duplicateLines.length} repeated line${duplicateLines.length === 1 ? "" : "s"} detected.`,
      fix: "Remove copied or repeated blocks — repeated descriptions are a reused-content signal.",
    });
  }

  const links = raw.match(/https?:\/\/\S+/g) ?? [];
  const linkCount = links.length;
  if (linkCount > 3) {
    issues.push({
      code: "too_many_links",
      severity: "medium",
      message: `${linkCount} external links found in one text block.`,
      fix: "Keep only essential links (e.g. one relevant resource or social link).",
    });
  }
  const contactInfo = /[\w.+-]+@[\w-]+\.[a-z]{2,}|\+?\d[\d\s().-]{8,}\d/i.test(raw);
  if (contactInfo) {
    issues.push({
      code: "contact_info",
      severity: "low",
      message: "Contains an email address or phone number.",
      fix: "Put contact/business details in the channel About section instead of video metadata where possible.",
    });
  }

  return {
    issues,
    unusualCharacterCount,
    emojiCount,
    allCapsRatio,
    repeatedWordRatio,
    linkCount,
    contactInfo,
  };
}

function titleKeywordCandidates(title: string | undefined, keywords: string[] | undefined) {
  const list = [
    ...(keywords ?? []).map((k) => k.toLowerCase().trim()),
    ...splitWords(title ?? "").filter((w) => w.length >= 4 && !STOPWORDS.has(w)),
  ];
  return Array.from(new Set(list.filter((k) => k.length >= 3))).slice(0, 8);
}

/** Deterministic 0–100 score for a YouTube description with a clear breakdown. */
export function computeDescriptionScore(
  text: string | null | undefined,
  opts: { title?: string; keywords?: string[] } = {},
): DescriptionScore {
  const raw = text ?? "";
  const trimmed = raw.trim();
  const words = splitWords(trimmed);
  const sentences = trimmed.split(/[.!?…]+/).map((s) => s.trim()).filter(Boolean);
  const hashtags = Array.from(new Set(trimmed.match(/#[\w-]+/g) ?? []));
  const timestamps = trimmed.match(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g) ?? [];
  const links = trimmed.match(/https?:\/\/\S+/g) ?? [];
  const analysis = analyzeText(trimmed);
  const issues: AuditIssue[] = [];
  const suggestions: string[] = [];

  // Length (20)
  const chars = trimmed.length;
  let lengthScore = 0;
  if (chars >= 250 && chars <= 4000) lengthScore = 20;
  else if (chars >= 120) lengthScore = 15;
  else if (chars >= 50) lengthScore = 9;
  else if (chars > 0) lengthScore = 4;
  if (chars === 0) {
    issues.push({ code: "empty_description", severity: "high", message: "The description is empty.", fix: "Add a keyword-rich description of at least 250 characters." });
    suggestions.push("Write a 250–1200 character description with a short intro, what viewers will learn and a call to action.");
  } else if (chars < 120) {
    issues.push({ code: "short_description", severity: chars < 50 ? "high" : "medium", message: `Description is only ${chars} characters.`, fix: "Expand to at least 250 characters to give YouTube more context." });
  } else if (chars > 4500) {
    issues.push({ code: "long_description", severity: "low", message: "Description is close to YouTube's 5,000 character limit.", fix: "Trim unnecessary text while keeping the key information." });
  }

  // Keywords (25)
  const candidates = titleKeywordCandidates(opts.title, opts.keywords);
  const lower = trimmed.toLowerCase();
  const matched = candidates.filter((k) => lower.includes(k));
  const keywordScore = candidates.length
    ? Math.round((matched.length / candidates.length) * 25)
    : trimmed ? 12 : 0;
  if (candidates.length && matched.length < Math.min(2, candidates.length)) {
    issues.push({
      code: "missing_keywords",
      severity: "medium",
      message: "The main title keywords barely appear in the description.",
      fix: "Mention the main topic/keyword naturally in the first 1–2 lines and in the body.",
    });
    suggestions.push("Use the primary keyword from your title in the first sentence and repeat it naturally 2–3 times.");
  }

  // Structure & readability (20)
  const paragraphs = trimmed.split(/\n\s*\n/).filter((p) => p.trim().length > 0);
  const avgSentenceWords = sentences.length ? words.length / sentences.length : words.length;
  const sentencePart = avgSentenceWords <= 25 ? 10 : avgSentenceWords <= 35 ? 7 : 4;
  const structurePart = paragraphs.length >= 2 ? 10 : trimmed.includes("\n") ? 7 : 4;
  if (words.length > 60 && paragraphs.length < 2) {
    issues.push({ code: "wall_of_text", severity: "low", message: "The description is one dense block of text.", fix: "Break it into short paragraphs and use line breaks." });
  }

  // Call to action (10)
  const ctaMatch = /\b(subscribe|like|comment|share|watch|follow|join|visit|check out|download|sign up|learn more|turn on notifications|bell)\b/i.test(trimmed);
  const ctaScore = ctaMatch ? 10 : 0;
  if (trimmed && !ctaMatch) {
    suggestions.push("Add a clear call to action (subscribe, comment, watch next or visit a link).");
  }

  // Hashtags / timestamps / links (15)
  const hashtagScore = hashtags.length >= 1 && hashtags.length <= 3 ? 8 : hashtags.length >= 4 && hashtags.length <= 5 ? 4 : 0;
  if (hashtags.length > 5) {
    issues.push({ code: "too_many_hashtags", severity: "medium", message: `${hashtags.length} hashtags found.`, fix: "Use 1–3 relevant hashtags." });
  } else if (trimmed && hashtags.length === 0) {
    suggestions.push("Add 1–3 relevant hashtags at the end of the description.");
  }
  const timestampScore = timestamps.length >= 2 ? 4 : timestamps.length === 1 ? 2 : 0;
  if (trimmed && timestamps.length === 0) {
    suggestions.push("Add chapter timestamps (e.g. 00:00 Intro) — they improve navigation and can help search visibility.");
  }
  const linkScore = links.length >= 1 && links.length <= 3 ? 3 : 0;

  // Spam / unusual text (10)
  const penalty = analysis.issues.reduce((sum, issue) => {
    if (issue.severity === "critical") return sum + 6;
    if (issue.severity === "high") return sum + 5;
    if (issue.severity === "medium") return sum + 3;
    return sum + 1;
  }, 0);
  const spamScore = Math.max(0, 10 - penalty);
  issues.push(...analysis.issues);

  const total = clamp(lengthScore + keywordScore + sentencePart + structurePart + ctaScore + hashtagScore + timestampScore + linkScore + spamScore);

  const breakdown: ScorePart[] = [
    { key: "length", label: "Length", score: lengthScore, max: 20, note: `${chars} characters` },
    { key: "keywords", label: "Keyword relevance", score: keywordScore, max: 25, note: candidates.length ? `${matched.length}/${candidates.length} key terms found` : "Add keywords to evaluate" },
    { key: "readability", label: "Readability", score: sentencePart, max: 10, note: `${Math.round(avgSentenceWords)} words per sentence on average` },
    { key: "structure", label: "Structure", score: structurePart, max: 10, note: `${paragraphs.length} paragraph${paragraphs.length === 1 ? "" : "s"}` },
    { key: "cta", label: "Call to action", score: ctaScore, max: 10, note: ctaMatch ? "CTA found" : "No clear CTA" },
    { key: "hashtags", label: "Hashtags", score: hashtagScore, max: 8, note: hashtags.length ? `${hashtags.length} hashtag${hashtags.length === 1 ? "" : "s"}` : "No hashtags" },
    { key: "timestamps", label: "Timestamps", score: timestampScore, max: 4, note: timestamps.length ? `${timestamps.length} timestamp${timestamps.length === 1 ? "" : "s"}` : "No timestamps" },
    { key: "links", label: "Links", score: linkScore, max: 3, note: links.length ? `${links.length} link${links.length === 1 ? "" : "s"}` : "No links" },
    { key: "spam", label: "Clean text", score: spamScore, max: 10, note: analysis.issues.length ? `${analysis.issues.length} text issue${analysis.issues.length === 1 ? "" : "s"}` : "No unusual text detected" },
  ];

  return {
    score: total,
    breakdown,
    issues,
    suggestions: Array.from(new Set(suggestions)).slice(0, 8),
    stats: {
      characters: chars,
      words: words.length,
      sentences: sentences.length,
      hashtags,
      links: links.length,
      timestamps: timestamps.length,
    },
  };
}

/** Cleans invisible characters, spam formatting and duplicate lines from text. */
export function cleanText(
  input: string | null | undefined,
  opts: { maxEmoji?: number } = {},
): string {
  let text = (input ?? "")
    .normalize("NFKC")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFFFD]/g, "");
  text = text.replace(/([!?$*#])\1{2,}/g, "$1");

  let emojiCount = 0;
  const maxEmoji = opts.maxEmoji ?? 3;
  text = text.replace(/\p{Extended_Pictographic}/gu, (m) => {
    emojiCount++;
    return emojiCount <= maxEmoji ? m : "";
  });

  const words = text.split(/\s+/);
  const capsWords = words.filter((w) => w.length >= 4 && /^[A-Z0-9]+$/.test(w));
  if (capsWords.length >= 3 && capsWords.length / Math.max(1, words.length) > 0.3) {
    text = words
      .map((w) => (w.length >= 4 && /^[A-Z]+$/.test(w) ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w))
      .join(" ");
  }

  const seen = new Set<string>();
  const lines = text.split(/\r?\n/).filter((line) => {
    const key = line.trim().toLowerCase().replace(/\s+/g, " ");
    if (!key) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function cleanTitle(title: string | null | undefined): string {
  return cleanText(title, { maxEmoji: 2 }).replace(/\s+/g, " ").trim().slice(0, 100).trim();
}

export function cleanDescription(desc: string | null | undefined): string {
  return cleanText(desc, { maxEmoji: 3 }).slice(0, 5000).trim();
}

export interface AuditVideoInput {
  id: string;
  youtubeId: string;
  title: string;
  description?: string | null;
  tags: string[];
  thumbnailUrl?: string | null;
  publishedAt?: Date | null;
  durationSeconds: number;
  viewCount: number;
  likeCount: number;
  commentCount: number;
  privacyStatus?: string | null;
  publishAt?: Date | null;
  ctr?: number | null;
  avgRetention?: number | null;
}

export interface AuditChannelInput {
  id: string;
  title: string;
  description?: string | null;
  keywords?: string | null;
  avatarUrl?: string | null;
  bannerUrl?: string | null;
  subscriberCount: number;
  videoCount: number;
  watchHoursLast12m?: number | null;
  shortsViewsLast90d?: number | null;
  validPublicUploadsLast90d?: number | null;
  videos: AuditVideoInput[];
  analytics?: {
    averageViewPercentage?: number | null;
    impressionsCtr?: number | null;
    recentViews?: number;
  } | null;
}

export interface VideoAudit {
  videoId: string;
  youtubeId: string;
  title: string;
  score: number;
  descriptionScore: DescriptionScore;
  titleIssues: AuditIssue[];
  tagIssues: AuditIssue[];
  textIssues: AuditIssue[];
  issues: AuditIssue[];
}

export interface MonetizationCheck {
  key: string;
  label: string;
  status: "pass" | "warning" | "fail";
  score: number;
  summary: string;
  details: string[];
  actions: string[];
}

export interface DuplicatePair {
  videoAId: string;
  videoATitle: string;
  videoBId: string;
  videoBTitle: string;
  titleSimilarity: number;
  descriptionSimilarity: number;
  reasons: string[];
}

export interface RepeatedTemplate {
  kind: "title" | "description" | "tags";
  pattern: string;
  count: number;
  titles: string[];
}

export interface SuspiciousContent {
  videoId: string;
  title: string;
  category: string;
  severity: Severity;
  matchedTerms: string[];
  explanation: string;
  action: string;
}

export interface PostMonetizationRisk {
  title: string;
  severity: Severity;
  explanation: string;
  evidence: string[];
  action: string;
}

export interface MonetizationRequirement {
  key: string;
  label: string;
  required: string;
  current: string;
  met: boolean | null;
  note: string;
}

export interface MonetizationRequirements {
  estimatedStatus: "full_eligible" | "early_access_eligible" | "not_eligible" | "needs_data";
  statusLabel: string;
  statusNote: string;
  subscribers: number;
  watchHoursLast12m: number | null;
  shortsViewsLast90d: number | null;
  validPublicUploadsLast90d: number;
  full: {
    eligible: boolean | null;
    requirements: MonetizationRequirement[];
    shortfalls: string[];
  };
  earlyAccess: {
    eligible: boolean | null;
    requirements: MonetizationRequirement[];
    shortfalls: string[];
  };
  manualChecklist: string[];
}

export interface MonetizationReport {
  eligibility: "likely_ok" | "needs_attention" | "high_risk";
  readinessScore: number;
  summary: string;
  checks: MonetizationCheck[];
  duplicatePairs: DuplicatePair[];
  repeatedTemplates: RepeatedTemplate[];
  suspiciousContent: SuspiciousContent[];
  postMonetizationRisks: PostMonetizationRisk[];
  policyWatchlist: string[];
}

export interface ChannelAudit {
  generatedAt: string;
  overallContentScore: number;
  descriptionScores: Array<{ videoId: string; title: string; score: number; issues: number }>;
  videoAudits: VideoAudit[];
  unusualText: {
    affectedVideos: number;
    findings: Array<{ videoId: string; title: string; issue: AuditIssue }>;
  };
  monetization: {
    riskScore: number;
    riskLevel: "low" | "medium" | "high";
    reasons: string[];
    actions: string[];
  };
  reusedContent: {
    likelihood: number;
    level: "low" | "medium" | "high";
    signals: string[];
    actions: string[];
  };
  contentStrategy: {
    score: number;
    assessment: string;
    strengths: string[];
    gaps: string[];
    recommendations: string[];
  };
  coreIssues: AuditIssue[];
  boostOpportunities: Array<{ videoId: string; title: string; reason: string; action: string }>;
  monetizationReport: MonetizationReport;
  monetizationRequirements: MonetizationRequirements;
}

function titleIssuesFor(title: string): AuditIssue[] {
  const issues: AuditIssue[] = [];
  const trimmed = title.trim();
  const analysis = analyzeText(trimmed);
  for (const issue of analysis.issues) issues.push(issue);
  if (trimmed.length < 25) {
    issues.push({ code: "short_title", severity: "low", message: `Title is only ${trimmed.length} characters.`, fix: "Use 25–70 characters to convey the topic and value clearly." });
  } else if (trimmed.length > 70) {
    issues.push({ code: "long_title", severity: "medium", message: `Title is ${trimmed.length} characters and may be truncated.`, fix: "Keep the title at or below 70 characters." });
  }
  if (/\b(guaranteed|100%|free money|get rich|miracle|instantly viral)\b/i.test(trimmed)) {
    issues.push({ code: "misleading_claim", severity: "high", message: "Title contains a potentially misleading or exaggerated claim.", fix: "Use accurate, specific wording — misleading metadata can affect monetization and reach." });
  }
  return issues;
}

function tagIssuesFor(tags: string[]): AuditIssue[] {
  const issues: AuditIssue[] = [];
  if (tags.length === 0) {
    issues.push({ code: "no_tags", severity: "medium", message: "No tags are set.", fix: "Add 5–12 relevant tags (under 30 characters each)." });
  } else if (tags.length < 3) {
    issues.push({ code: "few_tags", severity: "low", message: `Only ${tags.length} tag${tags.length === 1 ? "" : "s"} set.`, fix: "Add a few more relevant tags that match search intent." });
  } else if (tags.length > 20) {
    issues.push({ code: "many_tags", severity: "low", message: `${tags.length} tags set — very broad tag lists add little ranking value.`, fix: "Focus on 5–15 specific tags." });
  }
  const unique = new Set(tags.map((t) => t.toLowerCase().trim()));
  const tooLong = tags.filter((t) => t.length > 30);
  if (tooLong.length) {
    issues.push({ code: "long_tags", severity: "low", message: `${tooLong.length} tag${tooLong.length === 1 ? "" : "s"} exceed 30 characters.`, fix: "Shorten long tags — YouTube ignores tags over 30 characters." });
  }
  if (unique.size !== tags.length && tags.length > 0) {
    issues.push({ code: "duplicate_tags", severity: "low", message: "Duplicate tags found.", fix: "Remove duplicate tags." });
  }
  return issues;
}

export function auditVideo(video: AuditVideoInput): VideoAudit {
  const descriptionScore = computeDescriptionScore(video.description, { title: video.title, keywords: video.tags });
  const titleIssues = titleIssuesFor(video.title);
  const tagIssues = tagIssuesFor(video.tags);
  const textIssues = analyzeText(`${video.title}\n${video.description ?? ""}`).issues;
  const issues = [...descriptionScore.issues, ...titleIssues, ...tagIssues]
    .filter((issue, index, arr) => arr.findIndex((i) => i.code === issue.code && i.message === issue.message) === index);
  const penalty = issues.reduce((sum, issue) => {
    if (issue.severity === "critical") return sum + 18;
    if (issue.severity === "high") return sum + 12;
    if (issue.severity === "medium") return sum + 7;
    return sum + 3;
  }, 0);
  const score = clamp(Math.round(descriptionScore.score * 0.6 + (100 - Math.min(100, penalty)) * 0.4));
  return {
    videoId: video.id,
    youtubeId: video.youtubeId,
    title: video.title,
    score,
    descriptionScore,
    titleIssues,
    tagIssues,
    textIssues,
    issues,
  };
}

function reusedPatternMatches(text: string) {
  return REUSED_CONTENT_PATTERNS.filter((pattern) => pattern.test(text));
}

export function computeChannelAudit(channel: AuditChannelInput): ChannelAudit {
  const videos = channel.videos;
  const videoAudits = videos.map((v) => auditVideo(v));
  const n = Math.max(1, videos.length);

  // Duplicate/identical metadata (reused or copy-pasted content signals).
  const descGroups = new Map<string, number>();
  const titleGroups = new Map<string, number>();
  const tagGroups = new Map<string, number>();
  let duplicateDescriptions = 0;
  let duplicateTitles = 0;
  let shortDescriptions = 0;
  let noMetadata = 0;
  let reusedPatternHits = 0;
  let unusualTextVideos = 0;
  const reusedExamples: string[] = [];

  for (let i = 0; i < videos.length; i++) {
    const v = videos[i];
    const dKey = normalizeForCompare(v.description);
    if (dKey.length > 20) {
      const count = (descGroups.get(dKey) ?? 0) + 1;
      descGroups.set(dKey, count);
      if (count > 1) duplicateDescriptions++;
    }
    const descLen = (v.description ?? "").trim().length;
    if (descLen < 50) shortDescriptions++;
    if (!descLen && v.tags.length === 0) noMetadata++;

    const tKey = normalizeForCompare(v.title);
    if (tKey) {
      const count = (titleGroups.get(tKey) ?? 0) + 1;
      titleGroups.set(tKey, count);
      if (count > 1) duplicateTitles++;
    }
    const tagKey = [...v.tags].map((t) => t.toLowerCase()).sort().join("|");
    if (tagKey) {
      const count = (tagGroups.get(tagKey) ?? 0) + 1;
      tagGroups.set(tagKey, count);
    }

    const combined = `${v.title}\n${v.description ?? ""}`;
    const matched = reusedPatternMatches(combined);
    if (matched.length) {
      reusedPatternHits++;
      if (reusedExamples.length < 5) reusedExamples.push(`${v.title} (matches: ${matched.map((m) => m.source.replace(/\\b|\//g, "")).join(", ")})`);
    }

    const textIssues = videoAudits[i].textIssues;
    if (textIssues.some((x) => x.severity === "high" || x.severity === "medium")) unusualTextVideos++;
  }

  // Near-duplicate detection (similar titles/descriptions, not just identical).
  const duplicatePairs: DuplicatePair[] = [];
  const nearDupVideos = new Set<string>();
  const pairLimit = Math.min(videos.length, 80);
  const tokenCache = videos.map((v) => ({
    title: tokenSet(v.title),
    desc: tokenSet(v.description),
  }));
  for (let i = 0; i < pairLimit; i++) {
    for (let j = i + 1; j < pairLimit; j++) {
      const a = videos[i];
      const b = videos[j];
      if (a.id === b.id) continue;
      const sameTitle = normalizeForCompare(a.title) === normalizeForCompare(b.title);
      const sameDesc =
        (a.description ?? "").trim().length >= 30 &&
        (b.description ?? "").trim().length >= 30 &&
        normalizeForCompare(a.description) === normalizeForCompare(b.description);
      const titleSimilarity = sameTitle
        ? 1
        : jaccardSimilarity(tokenCache[i].title, tokenCache[j].title);
      const descriptionSimilarity = sameDesc
        ? 1
        : (a.description ?? "").trim().length >= 30 && (b.description ?? "").trim().length >= 30
          ? jaccardSimilarity(tokenCache[i].desc, tokenCache[j].desc)
          : 0;
      const reasons: string[] = [];
      if (titleSimilarity >= 0.65) reasons.push(`titles ${Math.round(titleSimilarity * 100)}% similar`);
      if (descriptionSimilarity >= 0.7) {
        reasons.push(`descriptions ${Math.round(descriptionSimilarity * 100)}% similar`);
      }
      if (reasons.length) {
        duplicatePairs.push({
          videoAId: a.id,
          videoATitle: a.title,
          videoBId: b.id,
          videoBTitle: b.title,
          titleSimilarity: Math.round(titleSimilarity * 100) / 100,
          descriptionSimilarity: Math.round(descriptionSimilarity * 100) / 100,
          reasons,
        });
        nearDupVideos.add(a.id);
        nearDupVideos.add(b.id);
      }
    }
  }
  duplicatePairs.sort(
    (a, b) =>
      Math.max(b.titleSimilarity, b.descriptionSimilarity) -
      Math.max(a.titleSimilarity, a.descriptionSimilarity),
  );
  const duplicatePairsTop = duplicatePairs.slice(0, 20);
  const nearDupRatio = nearDupVideos.size / n;

  // Repeated title/description/tag templates (repetitious content signals).
  const titlePatternGroups = new Map<string, string[]>();
  const descOpeningGroups = new Map<string, string[]>();
  const tagSetGroups = new Map<string, string[]>();
  for (const v of videos) {
    const titlePattern = normalizeForCompare(v.title)
      .replace(/\b\d+\b/g, "#")
      .split(" ")
      .slice(0, 4)
      .join(" ");
    if (titlePattern) {
      const list = titlePatternGroups.get(titlePattern) ?? [];
      list.push(v.title);
      titlePatternGroups.set(titlePattern, list);
    }
    const descNorm = normalizeForCompare(v.description);
    if (descNorm.split(" ").length >= 6) {
      const opening = descNorm.split(" ").slice(0, 10).join(" ");
      const list = descOpeningGroups.get(opening) ?? [];
      list.push(v.title);
      descOpeningGroups.set(opening, list);
    }
    const tagKey = [...v.tags]
      .map((t) => t.toLowerCase().trim())
      .filter(Boolean)
      .sort()
      .join("|");
    if (tagKey) {
      const list = tagSetGroups.get(tagKey) ?? [];
      list.push(v.title);
      tagSetGroups.set(tagKey, list);
    }
  }
  const repeatedTemplates: RepeatedTemplate[] = [];
  for (const [pattern, titles] of titlePatternGroups) {
    if (titles.length >= 3) {
      repeatedTemplates.push({ kind: "title", pattern, count: titles.length, titles: titles.slice(0, 5) });
    }
  }
  for (const [pattern, titles] of descOpeningGroups) {
    if (titles.length >= 3) {
      repeatedTemplates.push({ kind: "description", pattern, count: titles.length, titles: titles.slice(0, 5) });
    }
  }
  for (const [pattern, titles] of tagSetGroups) {
    if (titles.length >= 3) {
      const tags = pattern.split("|");
      repeatedTemplates.push({
        kind: "tags",
        pattern: `Same tag set (${tags.length} tags: ${tags.slice(0, 3).join(", ")})`,
        count: titles.length,
        titles: titles.slice(0, 5),
      });
    }
  }
  repeatedTemplates.sort((a, b) => b.count - a.count);
  const repeatedTemplatesTop = repeatedTemplates.slice(0, 10);

  // Suspicious / reused / copyright-risk and sensitive-topic signals.
  const suspiciousAll: SuspiciousContent[] = [];
  const sensitiveVideos: Array<{ videoId: string; title: string; matched: string[] }> = [];
  for (const v of videos) {
    const text = `${v.title}\n${v.description ?? ""}\n${v.tags.join(" ")}`;
    for (const rule of SUSPICIOUS_CONTENT_CATEGORIES) {
      const matches = Array.from(
        new Set((text.match(rule.pattern) ?? []).map((m) => m.toLowerCase())),
      );
      if (matches.length) {
        suspiciousAll.push({
          videoId: v.id,
          title: v.title,
          category: rule.category,
          severity: rule.severity,
          matchedTerms: matches.slice(0, 5),
          explanation: rule.explanation,
          action: rule.action,
        });
      }
    }
    const sensitiveMatches = Array.from(
      new Set((text.match(SENSITIVE_TOPIC_PATTERN) ?? []).map((m) => m.toLowerCase())),
    );
    if (sensitiveMatches.length) {
      sensitiveVideos.push({ videoId: v.id, title: v.title, matched: sensitiveMatches.slice(0, 5) });
    }
  }
  const suspiciousContent = suspiciousAll.slice(0, 40);

  const duplicateDescriptionRatio = duplicateDescriptions / n;
  const duplicateTitleRatio = duplicateTitles / n;
  const shortDescriptionRatio = shortDescriptions / n;
  const reusedPatternRatio = reusedPatternHits / n;

  // Reused-content likelihood (0–100): higher = more signals of reused/unoriginal content.
  const reusedLikelihood = clamp(
    duplicateDescriptionRatio * 28 +
      duplicateTitleRatio * 16 +
      shortDescriptionRatio * 14 +
      reusedPatternRatio * 20 +
      nearDupRatio * 16 +
      (noMetadata / n) * 6,
  );
  const reusedLevel: "low" | "medium" | "high" = reusedLikelihood >= 60 ? "high" : reusedLikelihood >= 30 ? "medium" : "low";

  const reusedSignals: string[] = [];
  if (duplicateDescriptions > 0) reusedSignals.push(`${duplicateDescriptions} video${duplicateDescriptions === 1 ? "" : "s"} share an identical or copy-pasted description.`);
  if (duplicateTitles > 0) reusedSignals.push(`${duplicateTitles} duplicate title${duplicateTitles === 1 ? "" : "s"} detected.`);
  if (shortDescriptions > 0) reusedSignals.push(`${shortDescriptions} video${shortDescriptions === 1 ? "" : "s"} have very short or empty descriptions.`);
  if (reusedPatternHits > 0) reusedSignals.push(`${reusedPatternHits} video${reusedPatternHits === 1 ? "" : "s"} use titles/descriptions associated with compilations, re-uploads, clips or reposted content.`);
  if (nearDupVideos.size > 0) reusedSignals.push(`${nearDupVideos.size} video${nearDupVideos.size === 1 ? "" : "s"} are near-duplicates of other uploads (similar title/description).`);
  if (repeatedTemplatesTop.length) reusedSignals.push(`${repeatedTemplatesTop.length} repeated title/description/tag template${repeatedTemplatesTop.length === 1 ? "" : "s"} found across multiple uploads.`);
  if (reusedExamples.length) reusedSignals.push(`Examples: ${reusedExamples.join("; ")}`);
  if (!reusedSignals.length) reusedSignals.push("No duplicate descriptions, duplicate titles or reused-content keywords were detected in stored metadata.");

  const reusedActions = [
    "Make sure every upload adds original value (commentary, editing, teaching, analysis or on-camera presence).",
    "Rewrite copied descriptions in your own words and avoid re-uploading other creators' videos or compilations.",
    "Keep metadata accurate and avoid mass-produced, near-identical uploads.",
    "If you use third-party clips, add clear transformative commentary and rights you own or license.",
  ];

  // Monetization risk (0–100): higher = more risk.
  const spamVideos = videoAudits.filter((a) => a.issues.some((i) => ["unusual_characters", "emoji_spam", "repeated_punctuation", "all_caps", "keyword_stuffing", "duplicate_text", "too_many_links", "contact_info", "misleading_claim"].includes(i.code))).length;
  const spamRatio = spamVideos / n;
  const channelDescLen = (channel.description ?? "").trim().length;
  const brandingRisk = (channelDescLen < 100 ? 0.35 : 0) + ((channel.keywords ?? "").trim() ? 0 : 0.2);
  const monetizationRiskScore = clamp(
    reusedLikelihood * 0.5 +
      spamRatio * 100 * 0.22 +
      (shortDescriptionRatio * 100) * 0.12 +
      brandingRisk * 100 * 0.16,
  );
  const monetizationLevel: "low" | "medium" | "high" = monetizationRiskScore >= 60 ? "high" : monetizationRiskScore >= 30 ? "medium" : "low";

  const monetizationReasons: string[] = [];
  if (reusedLikelihood >= 30) monetizationReasons.push(`Repeated/reused-content signals: ${reusedLikelihood}/100 likelihood (${reusedLevel}).`);
  if (spamVideos > 0) monetizationReasons.push(`${spamVideos} video${spamVideos === 1 ? "" : "s"} contain unusual text, excessive formatting, suspicious links or exaggerated claims.`);
  if (shortDescriptions > 0) monetizationReasons.push(`${shortDescriptions} video${shortDescriptions === 1 ? "" : "s"} have thin descriptions, which reduces context and can look low-effort.`);
  if (channelDescLen < 100) monetizationReasons.push("Channel description is short — add a clear, original description of your channel.");
  if (!(channel.keywords ?? "").trim()) monetizationReasons.push("Channel keywords are missing.");
  if (!monetizationReasons.length) monetizationReasons.push("No major monetization risk signals found in your stored metadata. YouTube's review also considers copyright, originality and community guidelines.");

  const monetizationActions = [
    "Review the flagged videos first and rewrite copied or thin descriptions in your own words.",
    "Remove invisible/unusual characters, excessive emoji and repeated punctuation from titles and descriptions.",
    "Avoid misleading claims and exaggerated titles that do not match the video.",
    "Check that all clips, music and footage are original or properly licensed before applying for monetization.",
    "Add a strong channel description and 5–10 relevant channel keywords.",
  ];

  // Unusual text findings.
  const unusualFindings: ChannelAudit["unusualText"]["findings"] = [];
  for (const audit of videoAudits) {
    for (const issue of audit.textIssues) {
      if (issue.severity === "high" || issue.severity === "medium") {
        unusualFindings.push({ videoId: audit.videoId, title: audit.title, issue });
      }
    }
  }

  // Content strategy score.
  const dated = videos
    .map((v) => v.publishedAt)
    .filter((d): d is Date => Boolean(d))
    .sort((a, b) => b.getTime() - a.getTime());
  let consistencyScore = 45;
  let consistencyNote = "Upload history is too short to measure consistency.";
  if (dated.length >= 2) {
    const spanDays = Math.max(1, (dated[0].getTime() - dated[dated.length - 1].getTime()) / 86_400_000);
    const perWeek = dated.length / (spanDays / 7);
    const daysSinceLast = (Date.now() - dated[0].getTime()) / 86_400_000;
    if (perWeek >= 1 && daysSinceLast <= 14) { consistencyScore = 95; consistencyNote = "You upload consistently (about weekly or more) and recently."; }
    else if (perWeek >= 0.5) { consistencyScore = 75; consistencyNote = "Uploads are fairly regular (roughly every 1–2 weeks)."; }
    else if (daysSinceLast > 60) { consistencyScore = 25; consistencyNote = `Last upload was ${Math.round(daysSinceLast)} days ago.`; }
    else { consistencyScore = 55; consistencyNote = "Uploads are irregular — aim for a predictable schedule."; }
  }

  const topicKeys = new Set(videos.map((v) => splitWords(v.title).slice(0, 3).join(" ")).filter(Boolean));
  const topicVariety = videos.length ? topicKeys.size / videos.length : 0;
  const titleQualityAvg = videoAudits.length
    ? videoAudits.reduce((sum, a) => sum + (a.titleIssues.length ? Math.max(40, 100 - a.titleIssues.length * 15) : 100), 0) / videoAudits.length
    : 50;
  const metadataAvg = videoAudits.length
    ? videoAudits.reduce((sum, a) => sum + a.descriptionScore.score, 0) / videoAudits.length
    : 0;

  const engagementRatios = videos.map((v) => (v.viewCount > 0 ? (v.likeCount + v.commentCount * 2) / v.viewCount : 0));
  const avgEngagement = engagementRatios.length ? engagementRatios.reduce((a, b) => a + b, 0) / engagementRatios.length : 0;
  const engagementScore = clamp((avgEngagement / 0.08) * 100);

  const strategyScore = clamp(
    consistencyScore * 0.25 +
      metadataAvg * 0.25 +
      titleQualityAvg * 0.15 +
      Math.min(100, topicVariety * 140) * 0.15 +
      engagementScore * 0.2,
  );

  const strategyStrengths: string[] = [];
  const strategyGaps: string[] = [];
  const strategyRecs: string[] = [];
  if (consistencyScore >= 70) strategyStrengths.push(consistencyNote);
  else { strategyGaps.push(consistencyNote); strategyRecs.push("Pick a realistic fixed upload schedule (e.g. one or two videos per week) and stick to it for 8 weeks."); }
  if (metadataAvg >= 70) strategyStrengths.push(`Average description score is ${Math.round(metadataAvg)}/100.`);
  else { strategyGaps.push(`Average description score is ${Math.round(metadataAvg)}/100 — metadata needs work.`); strategyRecs.push("Rewrite the weakest 10 descriptions with a keyword in the first lines, chapters, a CTA and 1–3 hashtags."); }
  if (engagementScore >= 70) strategyStrengths.push("Audience engagement (likes and comments relative to views) is healthy.");
  else { strategyGaps.push("Engagement is below the 8% target used for likes + weighted comments."); strategyRecs.push("Ask one specific question in every video and pin a comment to drive replies."); }
  if (topicVariety >= 0.7) strategyStrengths.push("Your uploads cover a healthy variety of topics and formats.");
  else if (videos.length >= 4) { strategyGaps.push("Several uploads look alike in title/topic, which limits discovery."); strategyRecs.push("Plan content pillars and vary formats (tutorial, list, case study, Q&A, shorts)."); }
  if (videos.some((v) => (v.privacyStatus ?? "public") === "private" || v.publishAt)) {
    strategyRecs.push("Review scheduled/private videos and make sure your best evergreen videos are public and discoverable.");
  }
  if (!strategyStrengths.length) strategyStrengths.push("You have real channel data available to build a strategy from.");
  if (!strategyRecs.length) strategyRecs.push("Double down on your best-performing topics and refresh older high-view videos with better titles and thumbnails.");

  const strategyAssessment =
    strategyScore >= 75
      ? "Strong content strategy: consistent, well-optimized and varied enough to keep growing."
      : strategyScore >= 50
        ? "Solid foundation, but consistency and metadata quality can be improved to accelerate growth."
        : "Content strategy needs attention: improve upload consistency, descriptions and engagement.";

  // Boost opportunities (using stored analytics when present).
  const boostOpportunities: ChannelAudit["boostOpportunities"] = [];
  const sortedByViews = [...videos].sort((a, b) => b.viewCount - a.viewCount);
  for (const v of videos) {
    if (v.ctr != null && v.ctr < 4 && v.viewCount > 50) {
      boostOpportunities.push({ videoId: v.id, title: v.title, reason: `Click-through rate is ${v.ctr.toFixed(1)}% (below ~4%).`, action: "Test a cleaner thumbnail with larger subject and fewer words, and tighten the title to the main search phrase." });
    }
    if (v.avgRetention != null && v.avgRetention < 35 && v.viewCount > 50) {
      boostOpportunities.push({ videoId: v.id, title: v.title, reason: `Average view percentage is ${v.avgRetention.toFixed(0)}% — viewers leave early.`, action: "Add a faster hook in the first 15–30 seconds and remove slow intros." });
    }
  }
  for (const v of sortedByViews.slice(0, 3)) {
    if (!boostOpportunities.some((o) => o.videoId === v.id)) {
      boostOpportunities.push({ videoId: v.id, title: v.title, reason: "This is one of your top-performing videos.", action: "Refresh its title/description keywords, add chapters, and link it to related videos to compound views." });
    }
  }
  const topBoost = boostOpportunities.slice(0, 8);

  // Aggregate core issues (channel + videos), deduplicated and ordered by severity.
  const severityRank: Record<Severity, number> = { critical: 4, high: 3, medium: 2, low: 1 };
  const coreIssues: AuditIssue[] = [];
  if (channelDescLen < 100) coreIssues.push({ code: "channel_description_short", severity: "medium", message: "Channel description is short.", fix: "Write a 250+ character channel description explaining who your videos are for and what you cover." });
  if (!(channel.keywords ?? "").trim()) coreIssues.push({ code: "channel_keywords_missing", severity: "low", message: "Channel keywords are missing.", fix: "Add 5–10 relevant channel keywords in YouTube Studio (or Channel Settings in TubeIQ)." });
  if (reusedLikelihood >= 30) coreIssues.push({ code: "reused_content_signals", severity: reusedLevel === "high" ? "high" : "medium", message: `Reused-content risk signals detected (${reusedLikelihood}/100).`, fix: "Rewrite duplicated metadata, remove copy-pasted descriptions and ensure every upload is original or transformative." });
  if (unusualTextVideos > 0) coreIssues.push({ code: "unusual_text", severity: "high", message: `${unusualTextVideos} video${unusualTextVideos === 1 ? "" : "s"} contain unusual or spammy text patterns.`, fix: "Review flagged videos and clean titles/descriptions (remove hidden characters, excessive emoji, ALL CAPS and keyword stuffing)." });
  for (const audit of videoAudits) {
    for (const issue of audit.issues) {
      if (["unusual_characters", "misleading_claim", "keyword_stuffing", "keyword_stuffing"].includes(issue.code) || issue.severity === "high") {
        coreIssues.push({ ...issue, videoId: audit.videoId, message: `${audit.title}: ${issue.message}` });
      }
    }
  }
  const uniqueIssues = coreIssues
    .filter((issue, index, arr) => arr.findIndex((x) => x.code === issue.code && x.message === issue.message) === index)
    .sort((a, b) => severityRank[b.severity] - severityRank[a.severity])
    .slice(0, 14);

  const descriptionScores = videoAudits
    .map((a) => ({ videoId: a.videoId, title: a.title, score: a.descriptionScore.score, issues: a.issues.length }))
    .sort((a, b) => a.score - b.score)
    .slice(0, 12);

  const overallContentScore = clamp(
    strategyScore * 0.3 +
      (videoAudits.length ? videoAudits.reduce((s, a) => s + a.score, 0) / videoAudits.length : 50) * 0.45 +
      (100 - monetizationRiskScore) * 0.25,
  );

  // --- Comprehensive monetization policy report --------------------------
  const channelCompletenessScore = clamp(
    (channelDescLen >= 250 ? 40 : channelDescLen >= 100 ? 25 : channelDescLen > 0 ? 10 : 0) +
      ((channel.keywords ?? "").trim() ? 25 : 0) +
      (channel.avatarUrl ? 15 : 0) +
      (channel.bannerUrl ? 10 : 0) +
      (videos.length > 0 ? 10 : 0),
  );
  const copyrightPenalty = suspiciousAll.reduce(
    (sum, s) => sum + (s.severity === "high" ? 25 : s.severity === "medium" ? 12 : 6),
    0,
  );
  const copyrightScore = clamp(100 - Math.min(100, copyrightPenalty));
  const sensitiveScore = clamp(100 - sensitiveVideos.length * 20);
  const linksVideos = videoAudits.filter((a) =>
    a.issues.some((i) => i.code === "too_many_links" || i.code === "contact_info"),
  ).length;
  const linksScore = clamp(100 - (linksVideos / n) * 100);
  const misleadingScore = clamp(100 - spamRatio * 100);
  const originalScore = clamp(100 - reusedLikelihood);
  const repetitivePenalty =
    nearDupRatio * 60 +
    (repeatedTemplatesTop.length ? 20 : 0) +
    (videos.length >= 4 && topicVariety < 0.5 ? 20 : 0);
  const repetitiveScore = clamp(100 - Math.min(100, repetitivePenalty));

  const checkStatus = (score: number): "pass" | "warning" | "fail" =>
    score >= 80 ? "pass" : score >= 55 ? "warning" : "fail";

  const suspiciousByCategory = new Map<string, number>();
  for (const item of suspiciousAll) {
    suspiciousByCategory.set(item.category, (suspiciousByCategory.get(item.category) ?? 0) + 1);
  }

  const checks: MonetizationCheck[] = [
    {
      key: "originality",
      label: "Original content / reused content",
      status: checkStatus(originalScore),
      score: originalScore,
      summary:
        originalScore >= 80
          ? "Low reused-content risk signals in stored metadata."
          : reusedLikelihood >= 60
            ? "High reused-content risk: duplicate/repetitive uploads or copied metadata detected."
            : "Some reused-content risk signals detected.",
      details: reusedSignals.slice(0, 8),
      actions: reusedActions,
    },
    {
      key: "copyright",
      label: "Copyright & third-party content",
      status: checkStatus(copyrightScore),
      score: copyrightScore,
      summary:
        suspiciousAll.length === 0
          ? "No obvious compilation/re-upload/movie/music risk keywords detected."
          : `${suspiciousAll.length} video signal${suspiciousAll.length === 1 ? "" : "s"} suggest third-party, compilation, clip or music content — review licensing and transformative value.`,
      details: [...suspiciousByCategory.entries()].map(([category, count]) => `${category}: ${count} video${count === 1 ? "" : "s"}`),
      actions: Array.from(new Set(SUSPICIOUS_CONTENT_CATEGORIES.map((c) => c.action))),
    },
    {
      key: "misleading",
      label: "Misleading metadata & spam",
      status: checkStatus(misleadingScore),
      score: misleadingScore,
      summary:
        spamVideos === 0
          ? "No misleading claims, spam formatting or hidden-character issues detected."
          : `${spamVideos} video${spamVideos === 1 ? "" : "s"} contain misleading claims, spam formatting, unusual characters or suspicious text.`,
      details: videoAudits
        .filter((a) => a.issues.some((i) => ["misleading_claim", "unusual_characters", "keyword_stuffing", "emoji_spam", "repeated_punctuation", "all_caps", "duplicate_text", "contact_info", "too_many_links"].includes(i.code)))
        .slice(0, 8)
        .map((a) => `${a.title}: ${a.issues.find((i) => i.severity === "high" || i.severity === "medium")?.message ?? "metadata issue"}`),
      actions: [
        "Use accurate titles/thumbnails that match the video content.",
        "Remove exaggerated claims (guaranteed, 100%, instantly viral) and spam formatting.",
        "Remove hidden characters, excessive emoji and keyword stuffing.",
      ],
    },
    {
      key: "repetitious",
      label: "Repetitious / mass-produced content",
      status: checkStatus(repetitiveScore),
      score: repetitiveScore,
      summary:
        nearDupVideos.size === 0 && repeatedTemplatesTop.length === 0
          ? "No near-duplicate videos or repeated templates detected."
          : `${nearDupVideos.size} near-duplicate video${nearDupVideos.size === 1 ? "" : "s"} and ${repeatedTemplatesTop.length} repeated template${repeatedTemplatesTop.length === 1 ? "" : "s"} detected.`,
      details: [
        ...repeatedTemplatesTop.slice(0, 6).map((t) => `${t.kind} template used ${t.count} times: ${t.pattern}`),
        ...duplicatePairsTop.slice(0, 4).map((p) => `Similar uploads: "${p.videoATitle}" and "${p.videoBTitle}" (${p.reasons.join(", ")})`),
      ],
      actions: [
        "Vary titles, descriptions and tags instead of using the same template on every upload.",
        "Avoid uploading multiple near-identical videos; merge or transform them into original content.",
        "Add meaningful differences in topic, format and value per upload.",
      ],
    },
    {
      key: "branding",
      label: "Channel trust & completeness",
      status: checkStatus(channelCompletenessScore),
      score: channelCompletenessScore,
      summary:
        channelCompletenessScore >= 80
          ? "Channel branding and metadata are reasonably complete."
          : "Channel description, keywords, avatar/banner or uploads are incomplete — finish your channel profile.",
      details: [
        `Description: ${channelDescLen} characters`,
        `Channel keywords: ${(channel.keywords ?? "").trim() ? "present" : "missing"}`,
        `Avatar: ${channel.avatarUrl ? "present" : "missing"}, banner: ${channel.bannerUrl ? "present" : "missing"}`,
        `Stored videos: ${videos.length}`,
      ],
      actions: [
        "Write a clear 250+ character channel description and add 5–10 relevant channel keywords.",
        "Upload a recognizable profile picture and banner.",
      ],
    },
    {
      key: "links",
      label: "External links & contact spam",
      status: checkStatus(linksScore),
      score: linksScore,
      summary:
        linksVideos === 0
          ? "No excessive links or contact-info spam detected in video metadata."
          : `${linksVideos} video${linksVideos === 1 ? "" : "s"} contain excessive links or contact information.`,
      details: videoAudits
        .filter((a) => a.issues.some((i) => i.code === "too_many_links" || i.code === "contact_info"))
        .slice(0, 6)
        .map((a) => a.title),
      actions: [
        "Keep only essential links (1–3) and put business contact details in the channel About section.",
        "Avoid shortened/redirect links and off-platform payment or messaging redirects.",
      ],
    },
    {
      key: "sensitive",
      label: "Community & sensitive topic cues",
      status: checkStatus(sensitiveScore),
      score: sensitiveScore,
      summary:
        sensitiveVideos.length === 0
          ? "No sensitive-topic wording detected in stored metadata."
          : `${sensitiveVideos.length} video${sensitiveVideos.length === 1 ? "" : "s"} contain words that may need manual review for advertiser-friendly guidelines.`,
      details: sensitiveVideos.slice(0, 8).map((v) => `${v.title} (${v.matched.join(", ")})`),
      actions: [
        "Review flagged videos for violence, adult themes, profanity, gambling or other advertiser-friendly restrictions.",
        "Ensure titles/descriptions accurately represent the content and follow YouTube Community Guidelines.",
      ],
    },
  ];

  const failedChecks = checks.filter((c) => c.status === "fail");
  const warningChecks = checks.filter((c) => c.status === "warning");
  const eligibility: MonetizationReport["eligibility"] =
    failedChecks.length > 0 ? "high_risk" : warningChecks.length > 0 ? "needs_attention" : "likely_ok";
  const readinessScore = clamp(
    checks.reduce((sum, c) => sum + c.score, 0) / Math.max(1, checks.length),
  );

  const postMonetizationRisks: PostMonetizationRisk[] = [];
  if (reusedLikelihood >= 30 || nearDupVideos.size > 0 || repeatedTemplatesTop.length > 0) {
    postMonetizationRisks.push({
      title: "Reused or repetitious uploads",
      severity: reusedLikelihood >= 60 ? "high" : "medium",
      explanation:
        "YouTube reviews channels for reused, mass-produced or repetitious content. Uploading compilations, reposts or near-identical videos can cause monetization rejection or removal after approval.",
      evidence: [
        `Reused-content likelihood: ${reusedLikelihood}/100 (${reusedLevel})`,
        ...(nearDupVideos.size ? [`${nearDupVideos.size} near-duplicate videos`] : []),
        ...(repeatedTemplatesTop.length ? [`${repeatedTemplatesTop.length} repeated templates`] : []),
        ...duplicatePairsTop.slice(0, 2).map((p) => `"${p.videoATitle}" ↔ "${p.videoBTitle}" (${p.reasons.join(", ")})`),
      ],
      action:
        "Remove/transform flagged uploads, rewrite copied metadata and ensure every video adds original value.",
    });
  }
  if (suspiciousAll.length > 0) {
    postMonetizationRisks.push({
      title: "Copyright / third-party content risk",
      severity: suspiciousAll.some((s) => s.severity === "high") ? "high" : "medium",
      explanation:
        "Clips, compilations, movies/TV, music or reposted content can trigger copyright claims and reused-content reviews even after monetization is approved.",
      evidence: [...suspiciousByCategory.entries()].map(([category, count]) => `${category}: ${count}`),
      action:
        "Use licensed/original footage and music; add substantial transformative commentary or remove the third-party content.",
    });
  }
  if (spamVideos > 0) {
    postMonetizationRisks.push({
      title: "Misleading metadata or spam patterns",
      severity: spamVideos / n > 0.3 ? "high" : "medium",
      explanation:
        "Misleading titles, thumbnails or descriptions, keyword stuffing, hidden characters and spammy links can lead to strikes, demonetization or removal of monetization.",
      evidence: checks.find((c) => c.key === "misleading")?.details.slice(0, 5) ?? [],
      action: "Make titles/thumbnails accurately match the video and clean spam formatting from metadata.",
    });
  }
  if (shortDescriptionRatio >= 0.3) {
    postMonetizationRisks.push({
      title: "Thin or low-effort metadata",
      severity: shortDescriptionRatio >= 0.6 ? "medium" : "low",
      explanation:
        "Very short or empty descriptions across many uploads can make content look low-effort or mass-produced.",
      evidence: [`${shortDescriptions} of ${videos.length} videos have descriptions under 50 characters`],
      action: "Write unique descriptions with context, chapters and a call to action for each video.",
    });
  }
  if (channelCompletenessScore < 60) {
    postMonetizationRisks.push({
      title: "Incomplete channel profile",
      severity: "low",
      explanation:
        "An incomplete channel profile reduces trust and can make review harder for YouTube's monetization team.",
      evidence: checks.find((c) => c.key === "branding")?.details ?? [],
      action: "Complete the channel description, keywords, avatar and banner before applying or expanding monetization.",
    });
  }
  if (sensitiveVideos.length > 0) {
    postMonetizationRisks.push({
      title: "Sensitive or advertiser-unfriendly topic cues",
      severity: "medium",
      explanation:
        "Certain topics can limit ads or require review. Repeated sensitive content can reduce monetization or cause post-approval policy issues.",
      evidence: sensitiveVideos.slice(0, 5).map((v) => `${v.title}: ${v.matched.join(", ")}`),
      action: "Review flagged videos against Community Guidelines and advertiser-friendly content rules.",
    });
  }

  const policyWatchlist = [
    "Do not delete and re-upload the same videos, or upload compilations/reposts without substantial original value.",
    "Do not use misleading titles, thumbnails or descriptions that do not match the actual video.",
    "Do not use copyrighted music, clips, movies or TV footage without permission or clear transformative commentary.",
    "Do not buy views, subscribers, likes or use bots/artificial traffic.",
    "Do not switch to unrelated, low-quality or mass-produced content after monetization.",
    "Avoid excessive external links, contact spam, adult/violent content and Community Guidelines violations.",
    "Keep metadata accurate — misleading changes after approval can trigger a policy review.",
  ];

  const monetizationReport: MonetizationReport = {
    eligibility,
    readinessScore,
    summary:
      eligibility === "high_risk"
        ? `High monetization risk: ${failedChecks.map((c) => c.label).join(", ")}. Fix these before applying or expect review issues.`
        : eligibility === "needs_attention"
          ? `Needs attention: ${warningChecks.map((c) => c.label).join(", ")}. Address warnings to reduce rejection or post-monetization review risk.`
          : "No major monetization policy red flags detected in stored metadata. YouTube's actual review also checks video/audio content, copyright and Community Guidelines.",
    checks,
    duplicatePairs: duplicatePairsTop,
    repeatedTemplates: repeatedTemplatesTop,
    suspiciousContent,
    postMonetizationRisks,
    policyWatchlist,
  };

  // --- Monetization eligibility requirements (YouTube Partner Program) -----
  const subscribers = channel.subscriberCount;
  const watchHours = channel.watchHoursLast12m ?? null;
  const shortsViews = channel.shortsViewsLast90d ?? null;
  const uploadsLast90d = channel.validPublicUploadsLast90d ?? 0;
  const policyRisk = monetizationReport.eligibility === "high_risk";
  const orMet = (a: boolean | null, b: boolean | null): boolean | null =>
    a === true || b === true ? true : a === false && b === false ? false : null;

  const fullSubsMet = subscribers >= 1000;
  const fullWatchMet = watchHours == null ? null : watchHours >= 4000;
  const fullShortsMet = shortsViews == null ? null : shortsViews >= 10_000_000;
  const fullContentMet = orMet(fullWatchMet, fullShortsMet);
  const fullRaw: boolean | null = !fullSubsMet ? false : fullContentMet;
  const fullEligible: boolean | null = policyRisk ? false : fullRaw;

  const earlySubsMet = subscribers >= 500;
  const earlyUploadsMet = uploadsLast90d >= 3;
  const earlyWatchMet = watchHours == null ? null : watchHours >= 3000;
  const earlyShortsMet = shortsViews == null ? null : shortsViews >= 3_000_000;
  const earlyContentMet = orMet(earlyWatchMet, earlyShortsMet);
  const earlyRaw: boolean | null =
    !earlySubsMet || !earlyUploadsMet ? false : earlyContentMet;
  const earlyEligible: boolean | null = policyRisk ? false : earlyRaw;

  const policyRequirement: MonetizationRequirement = {
    key: "policy",
    label: "Channel policy & originality",
    required: "No active Community Guidelines strikes, no reused/misleading content issues",
    current:
      monetizationReport.eligibility === "high_risk"
        ? "High-risk policy issues detected in the audit"
        : monetizationReport.eligibility === "needs_attention"
          ? "Policy warnings detected in the audit"
          : "No major policy risks detected in stored metadata",
    met: policyRisk ? false : monetizationReport.eligibility === "needs_attention" ? null : true,
    note: "Review the monetization policy report above and confirm strikes in YouTube Studio.",
  };

  const watchCurrent =
    watchHours != null
      ? `${Math.round(watchHours).toLocaleString()} watch hours (last 12 months)`
      : "Watch hours unavailable — sync YouTube Analytics";
  const shortsCurrent =
    shortsViews != null
      ? `${Math.round(shortsViews).toLocaleString()} Shorts views (last 90 days)`
      : "Shorts views unavailable — sync YouTube Analytics";

  const fullRequirements: MonetizationRequirement[] = [
    {
      key: "subscribers",
      label: "Subscribers",
      required: "1,000 subscribers",
      current: `${subscribers.toLocaleString()} subscribers`,
      met: fullSubsMet,
      note: fullSubsMet
        ? "Meets the subscriber requirement."
        : `Need ${(1000 - subscribers).toLocaleString()} more subscribers.`,
    },
    {
      key: "watch_or_shorts",
      label: "Watch time or Shorts views",
      required:
        "4,000 valid public watch hours in the last 12 months OR 10,000,000 valid public Shorts views in the last 90 days",
      current: `${watchCurrent}; ${shortsCurrent}`,
      met: fullContentMet,
      note:
        fullContentMet === true
          ? "Meets at least one of the watch-time / Shorts requirements."
          : fullContentMet === false
            ? "Neither watch-time nor Shorts threshold met yet."
            : "Not enough analytics data to confirm — sync analytics.",
    },
    policyRequirement,
  ];

  const earlyRequirements: MonetizationRequirement[] = [
    {
      key: "subscribers",
      label: "Subscribers",
      required: "500 subscribers (early access)",
      current: `${subscribers.toLocaleString()} subscribers`,
      met: earlySubsMet,
      note: earlySubsMet
        ? "Meets the early-access subscriber requirement."
        : `Need ${(500 - subscribers).toLocaleString()} more subscribers.`,
    },
    {
      key: "uploads",
      label: "Recent public uploads",
      required: "3 valid public uploads in the last 90 days",
      current: `${uploadsLast90d} valid public upload${uploadsLast90d === 1 ? "" : "s"} in the last 90 days`,
      met: earlyUploadsMet,
      note: earlyUploadsMet
        ? "Meets the recent-upload requirement."
        : `Upload ${Math.max(0, 3 - uploadsLast90d)} more public video${Math.max(0, 3 - uploadsLast90d) === 1 ? "" : "s"} in the next 90 days.`,
    },
    {
      key: "watch_or_shorts",
      label: "Watch time or Shorts views",
      required:
        "3,000 valid public watch hours in the last 12 months OR 3,000,000 valid public Shorts views in the last 90 days",
      current: `${watchCurrent}; ${shortsCurrent}`,
      met: earlyContentMet,
      note:
        earlyContentMet === true
          ? "Meets at least one early-access watch-time / Shorts requirement."
          : earlyContentMet === false
            ? "Neither early-access watch-time nor Shorts threshold met yet."
            : "Not enough analytics data to confirm — sync analytics.",
    },
    policyRequirement,
  ];

  const fullShortfalls: string[] = [];
  if (!fullSubsMet) {
    fullShortfalls.push(
      `Need ${(1000 - subscribers).toLocaleString()} more subscribers (currently ${subscribers.toLocaleString()}).`,
    );
  }
  if (fullContentMet === false) {
    if (watchHours != null) {
      fullShortfalls.push(
        `Need ${Math.max(0, Math.ceil(4000 - watchHours)).toLocaleString()} more valid public watch hours in the last 12 months.`,
      );
    }
    if (shortsViews != null) {
      fullShortfalls.push(
        `Or need ${Math.max(0, 10_000_000 - shortsViews).toLocaleString()} more valid public Shorts views in the last 90 days.`,
      );
    }
  } else if (fullContentMet === null) {
    fullShortfalls.push("Sync YouTube Analytics to measure watch hours and Shorts views accurately.");
  }
  if (policyRisk) {
    fullShortfalls.push("Fix high-risk policy issues in the monetization report before applying.");
  }

  const earlyShortfalls: string[] = [];
  if (!earlySubsMet) {
    earlyShortfalls.push(
      `Need ${(500 - subscribers).toLocaleString()} more subscribers for early access (currently ${subscribers.toLocaleString()}).`,
    );
  }
  if (!earlyUploadsMet) {
    earlyShortfalls.push(
      `Need ${Math.max(0, 3 - uploadsLast90d)} more valid public upload${Math.max(0, 3 - uploadsLast90d) === 1 ? "" : "s"} in the last 90 days.`,
    );
  }
  if (earlyContentMet === false) {
    if (watchHours != null) {
      earlyShortfalls.push(
        `Need ${Math.max(0, Math.ceil(3000 - watchHours)).toLocaleString()} more valid public watch hours in the last 12 months.`,
      );
    }
    if (shortsViews != null) {
      earlyShortfalls.push(
        `Or need ${Math.max(0, 3_000_000 - shortsViews).toLocaleString()} more valid public Shorts views in the last 90 days.`,
      );
    }
  } else if (earlyContentMet === null) {
    earlyShortfalls.push("Sync YouTube Analytics to measure early-access watch hours / Shorts views.");
  }
  if (policyRisk) {
    earlyShortfalls.push("Resolve high-risk policy issues before monetization review.");
  }

  let estimatedStatus: MonetizationRequirements["estimatedStatus"];
  let statusLabel: string;
  let statusNote: string;
  if (fullEligible === true) {
    estimatedStatus = "full_eligible";
    statusLabel = "Likely eligible for full monetization";
    statusNote =
      "Your stored channel data meets the main YouTube Partner Program thresholds (1,000 subscribers + watch hours/Shorts). Final approval also requires Community Guidelines compliance, AdSense, 2FA and YouTube review.";
  } else if (earlyEligible === true) {
    estimatedStatus = "early_access_eligible";
    statusLabel = "Likely eligible for early access";
    statusNote =
      "Your channel meets the early-access thresholds (500 subscribers, 3 public uploads and watch time/Shorts). Full monetization needs 1,000 subscribers + 4,000 watch hours or 10M Shorts views.";
  } else if (fullEligible === false && earlyEligible === false) {
    estimatedStatus = "not_eligible";
    statusLabel = "Not yet eligible based on stored data";
    statusNote =
      "Complete the unmet requirements below. YouTube also requires no active Community Guidelines strikes, a linked AdSense account, 2-Step Verification and an eligible country.";
  } else {
    estimatedStatus = "needs_data";
    statusLabel = "Cannot confirm yet — analytics data missing";
    statusNote =
      "Subscriber/upload data is available, but watch hours or Shorts views are missing. Click Sync analytics in Analytics to fetch real YouTube Analytics data.";
  }

  const monetizationRequirements: MonetizationRequirements = {
    estimatedStatus,
    statusLabel,
    statusNote,
    subscribers,
    watchHoursLast12m: watchHours,
    shortsViewsLast90d: shortsViews,
    validPublicUploadsLast90d: uploadsLast90d,
    full: { eligible: fullEligible, requirements: fullRequirements, shortfalls: fullShortfalls },
    earlyAccess: {
      eligible: earlyEligible,
      requirements: earlyRequirements,
      shortfalls: earlyShortfalls,
    },
    manualChecklist: [
      "Confirm there are no active Community Guidelines strikes in YouTube Studio → Channel → Community Guidelines.",
      "Link your AdSense for YouTube account and complete AdSense verification.",
      "Enable 2-Step Verification on your Google account.",
      "Make sure you live in a country/region where the YouTube Partner Program is available.",
      "Follow YouTube channel monetization policies and avoid reused, misleading or mass-produced content.",
      "YouTube does not expose live monetization approval status to TubeIQ — check YouTube Studio → Earn for your official status.",
    ],
  };

  return {
    generatedAt: new Date().toISOString(),
    overallContentScore,
    descriptionScores,
    videoAudits,
    unusualText: { affectedVideos: unusualTextVideos, findings: unusualFindings.slice(0, 30) },
    monetization: {
      riskScore: monetizationRiskScore,
      riskLevel: monetizationLevel,
      reasons: monetizationReasons,
      actions: monetizationActions,
    },
    reusedContent: {
      likelihood: reusedLikelihood,
      level: reusedLevel,
      signals: reusedSignals,
      actions: reusedActions,
    },
    contentStrategy: {
      score: strategyScore,
      assessment: strategyAssessment,
      strengths: strategyStrengths,
      gaps: strategyGaps,
      recommendations: strategyRecs,
    },
    coreIssues: uniqueIssues,
    boostOpportunities: topBoost,
    monetizationReport,
    monetizationRequirements,
  };
}
