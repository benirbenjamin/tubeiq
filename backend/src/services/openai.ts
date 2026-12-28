import OpenAI from "openai";
import { zodResponseFormat } from "openai/helpers/zod";
import { z } from "zod";
import { env } from "../config/env.js";
import { prisma } from "../lib/prisma.js";
import { logger } from "../lib/logger.js";
import { cache } from "../lib/redis.js";
import { HttpError } from "../middleware/error.js";
import { assertCredits, consumeCredits } from "./credits.js";

// ===========================================================================
// CLIENT & CONFIG
// ===========================================================================

const INPUT_PRICE_PER_M = Number(process.env.AI_INPUT_PRICE_PER_M ?? 0.27);
const OUTPUT_PRICE_PER_M = Number(process.env.AI_OUTPUT_PRICE_PER_M ?? 1.1);

// --- Text / analysis provider ---------------------------------------------
// DeepSeek by default when a DEEPSEEK_API_KEY is present. DeepSeek exposes an
// OpenAI-compatible API, so we reuse the official SDK with a custom base URL.
// Set AI_TEXT_PROVIDER=openai to use OpenAI for text instead.
const textProvider: "deepseek" | "openai" =
  env.AI_TEXT_PROVIDER === "openai" || !env.DEEPSEEK_API_KEY ? "openai" : "deepseek";

const textClient = (() => {
  if (textProvider === "deepseek") {
    return env.DEEPSEEK_API_KEY
      ? new OpenAI({
          apiKey: env.DEEPSEEK_API_KEY,
          baseURL: env.DEEPSEEK_BASE_URL || "https://api.deepseek.com",
          timeout: 120_000,
          maxRetries: 0,
        })
      : null;
  }
  return env.OPENAI_API_KEY
    ? new OpenAI({ apiKey: env.OPENAI_API_KEY, timeout: 90_000, maxRetries: 0 })
    : null;
})();

// --- Image generation provider (OpenAI) -----------------------------------
const imageClient = env.OPENAI_API_KEY
  ? new OpenAI({
      apiKey: env.OPENAI_API_KEY,
      baseURL: env.OPENAI_IMAGE_BASE_URL || undefined,
      timeout: 120_000,
      maxRetries: 0,
    })
  : null;

function textModel(): string {
  if (textProvider === "deepseek") return env.DEEPSEEK_MODEL || "deepseek-chat";
  if (!env.OPENAI_MODEL) {
    throw new HttpError(500, "OPENAI_MODEL is not configured. Run `npm run ai:verify`.");
  }
  return env.OPENAI_MODEL;
}

/** Model name used for persisted analysis records / admin display. */
export function activeTextModelName(): string {
  if (textProvider === "deepseek") return env.DEEPSEEK_MODEL || "deepseek-chat";
  return env.OPENAI_MODEL || "unconfigured";
}

function imageModel(): string {
  if (!env.OPENAI_IMAGE_MODEL) {
    throw new HttpError(500, "OPENAI_IMAGE_MODEL is not configured.");
  }
  return env.OPENAI_IMAGE_MODEL;
}

function extractJson(text: string): string {
  const trimmed = text.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  if (fenced) return fenced[1];
  const first = trimmed.indexOf("{");
  const last = trimmed.lastIndexOf("}");
  if (first >= 0 && last > first) return trimmed.slice(first, last + 1);
  return trimmed;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ===========================================================================
// GENERIC STRUCTURED RUNNER
// ===========================================================================

interface RunOptions<S extends z.ZodTypeAny> {
  feature: string;
  userId: string;
  schema: S;
  schemaName: string;
  system: string;
  prompt: string;
  temperature?: number;
  maxTokens?: number;
  cacheKey?: string;
  cacheTtl?: number;
  credits?: number;
}

async function runStructured<S extends z.ZodTypeAny>(opts: RunOptions<S>): Promise<z.infer<S>> {
  if (!textClient) {
    throw new HttpError(
      500,
      textProvider === "deepseek"
        ? "DEEPSEEK_API_KEY is not configured"
        : "OPENAI_API_KEY is not configured",
    );
  }
  const activeModel = textModel();

  if (opts.cacheKey) {
    const cached = await cache.get<z.infer<S>>(`ai:${opts.cacheKey}`);
    if (cached) return cached;
  }

  await assertCredits(opts.userId, opts.credits ?? 1);

  const started = Date.now();
  const jsonSchema = zodResponseFormat(opts.schema, opts.schemaName).json_schema.schema;
  const systemWithSchema =
    `${opts.system}\n\nReturn ONLY a single JSON object that validates against this JSON Schema ` +
    `(no markdown fences, no commentary):\n${JSON.stringify(jsonSchema)}`;

  // DeepSeek supports json_object (not json_schema). OpenAI: try json_schema
  // first, then fall back to json_object for models/accounts without it.
  const formats: Array<Record<string, unknown>> =
    textProvider === "openai"
      ? [zodResponseFormat(opts.schema, opts.schemaName) as unknown as Record<string, unknown>, { type: "json_object" }]
      : [{ type: "json_object" }];

  let lastErr: unknown;

  outer: for (const responseFormat of formats) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const completion = await textClient.chat.completions.create({
          model: activeModel,
          temperature: opts.temperature ?? 0.7,
          max_tokens: opts.maxTokens ?? 2000,
          messages: [
            { role: "system", content: systemWithSchema },
            { role: "user", content: opts.prompt },
          ],
          response_format: responseFormat as never,
        });

        const content = completion.choices[0]?.message?.content;
        if (!content) throw new Error("Empty AI response");

        const parsed = opts.schema.parse(JSON.parse(extractJson(content)));
        const usage = completion.usage;
        const inputTokens = usage?.prompt_tokens ?? 0;
        const outputTokens = usage?.completion_tokens ?? 0;
        const costUsd =
          (inputTokens / 1_000_000) * INPUT_PRICE_PER_M +
          (outputTokens / 1_000_000) * OUTPUT_PRICE_PER_M;
        const latencyMs = Date.now() - started;

        await Promise.all([
          prisma.aIUsage.create({
            data: {
              userId: opts.userId,
              feature: opts.feature,
              model: activeModel,
              inputTokens,
              outputTokens,
              costUsd,
              credits: opts.credits ?? 1,
              success: true,
            },
          }),
          consumeCredits(opts.userId, opts.credits ?? 1),
        ]);

        if (opts.cacheKey) await cache.set(`ai:${opts.cacheKey}`, parsed, opts.cacheTtl ?? 3600);

        logger.info(
          { feature: opts.feature, provider: textProvider, model: activeModel, inputTokens, outputTokens, latencyMs, costUsd },
          "AI call completed",
        );
        return parsed;
      } catch (err) {
        lastErr = err;
        const status = (err as { status?: number }).status;
        const message = err instanceof Error ? err.message : "";

        // Model/account does not support json_schema → try json_object instead.
        if (
          textProvider === "openai" &&
          responseFormat.type === "json_schema" &&
          (/response_format|json_schema|not supported|unsupported/i.test(message) || status === 400)
        ) {
          continue outer;
        }

        // Malformed JSON / schema mismatch → retry the same format.
        const parseIssue = err instanceof SyntaxError || (err as { name?: string }).name === "ZodError";
        const retryable = parseIssue || !status || status === 429 || status >= 500;
        if (!retryable || attempt === 3) break;
        await sleep(500 * 2 ** (attempt - 1));
      }
    }
  }

  await prisma.aIUsage
    .create({
      data: {
        userId: opts.userId,
        feature: opts.feature,
        model: activeModel,
        success: false,
        credits: 0,
      },
    })
    .catch(() => {});

  logger.error({ err: lastErr, feature: opts.feature, provider: textProvider }, "AI call failed");
  throw new HttpError(502, "The AI service could not complete this request. Please try again.");
}

const SYSTEM_BASE =
  "You are TubeIQ, an expert YouTube growth strategist and SEO specialist. " +
  "You analyze real channel data and give concrete, ethical, accurate advice. " +
  "Never invent metrics that were not provided. Never suggest misleading clickbait. " +
  "Return only data matching the requested JSON schema.";

// ===========================================================================
// SCHEMAS
// ===========================================================================

const recSchema = z.object({
  type: z.enum(["title", "description", "thumbnail", "keywords", "channel_description", "playlist", "metadata"]),
  priority: z.enum(["low", "medium", "high", "critical"]),
  currentValue: z.string().nullable(),
  suggestedValue: z.string().nullable(),
  reason: z.string(),
  expectedBenefit: z.string().nullable(),
});
type Recommendation = z.infer<typeof recSchema>;

const notesSchema = z.object({
  seo: z.string(),
  videoSeo: z.string(),
  thumbnails: z.string(),
  titles: z.string(),
  consistency: z.string(),
  engagement: z.string(),
  retention: z.string(),
  performance: z.string(),
  strategy: z.string(),
});

const channelAnalysisSchema = z.object({
  summary: z.string(),
  niche: z.string(),
  strengths: z.array(z.string()),
  weaknesses: z.array(z.string()),
  criticalProblems: z.array(z.string()),
  opportunities: z.array(z.string()),
  categoryNotes: notesSchema,
  priorityRecommendations: z.array(recSchema),
});

const videoAnalysisSchema = z.object({
  titleAssessment: z.string(),
  descriptionAssessment: z.string(),
  thumbnailAssessment: z.string(),
  seoAssessment: z.string(),
  strengths: z.array(z.string()),
  weaknesses: z.array(z.string()),
  recommendations: z.array(recSchema),
});

const thumbnailAnalysisSchema = z.object({
  score: z.number(),
  composition: z.string(),
  textReadability: z.string(),
  colorContrast: z.string(),
  emotionalAppeal: z.string(),
  suggestions: z.array(z.string()),
  recommendedChanges: z.array(z.string()),
});

const titlesSchema = z.object({
  titles: z.array(
    z.object({
      title: z.string(),
      rationale: z.string(),
      keywords: z.array(z.string()),
    }),
  ),
});

const descriptionSchema = z.object({
  description: z.string(),
  hashtags: z.array(z.string()),
  keywords: z.array(z.string()),
});

const channelDescriptionSchema = z.object({
  description: z.string(),
  keywords: z.array(z.string()),
});

const keywordsSchema = z.object({
  keywords: z.array(
    z.object({
      keyword: z.string(),
      intent: z.enum(["search", "browse", "suggested", "broad"]),
      relevance: z.number(),
    }),
  ),
  tags: z.array(z.string()),
});

const thumbnailConceptSchema = z.object({
  concept: z.string(),
  headlineText: z.string(),
  visualDescription: z.string(),
  colorPalette: z.array(z.string()),
  imagePrompt: z.string(),
});

const ideasSchema = z.object({
  ideas: z.array(
    z.object({
      title: z.string(),
      description: z.string(),
      thumbnailConcept: z.string(),
      audience: z.string(),
      format: z.string(),
      rationale: z.string(),
      score: z.number(),
    }),
  ),
});

const calendarSchema = z.object({
  entries: z.array(
    z.object({
      date: z.string(),
      title: z.string(),
      format: z.string(),
      rationale: z.string(),
    }),
  ),
});

const competitorSchema = z.object({
  summary: z.string(),
  observations: z.array(z.string()),
  contentGaps: z.array(z.string()),
  opportunities: z.array(z.string()),
  recommendedAngles: z.array(z.string()),
});

const optimizationPlanSchema = z.object({
  recommendations: z.array(recSchema),
});

const performanceSchema = z.object({
  summary: z.string(),
  improvements: z.array(z.string()),
  declines: z.array(z.string()),
  possibleCauses: z.array(z.string()),
  caveats: z.array(z.string()),
});

const reportSchema = z.object({
  summary: z.string(),
  highlights: z.array(z.string()),
  concerns: z.array(z.string()),
  nextSteps: z.array(z.string()),
});

const commentRepliesSchema = z.object({
  sentiment: z.string(),
  replies: z.array(
    z.object({
      text: z.string(),
      tone: z.string(),
      rationale: z.string(),
    }),
  ),
});

const auditFixesSchema = z.object({
  channel: z.object({
    title: z.string(),
    description: z.string(),
    keywords: z.array(z.string()),
  }),
  videos: z.array(
    z.object({
      videoId: z.string(),
      title: z.string(),
      description: z.string(),
      tags: z.array(z.string()),
      changesSummary: z.array(z.string()),
    }),
  ),
});

const contentAuditSchema = z.object({
  summary: z.string(),
  monetization: z.object({
    riskLevel: z.enum(["low", "medium", "high"]),
    explanation: z.string(),
    actions: z.array(z.string()),
  }),
  reusedContent: z.object({
    likelihood: z.number(),
    explanation: z.string(),
    signals: z.array(z.string()),
    actions: z.array(z.string()),
  }),
  unusualText: z.object({
    summary: z.string(),
    findings: z.array(z.string()),
    actions: z.array(z.string()),
  }),
  contentStrategy: z.object({
    assessment: z.string(),
    strengths: z.array(z.string()),
    gaps: z.array(z.string()),
    pillars: z.array(z.string()),
  }),
  boostStrategy: z.object({
    goal: z.string(),
    steps: z.array(
      z.object({
        priority: z.enum(["high", "medium", "low"]),
        title: z.string(),
        action: z.string(),
        expectedImpact: z.string(),
      }),
    ),
    videoFixes: z.array(
      z.object({
        videoTitle: z.string(),
        issue: z.string(),
        fix: z.string(),
      }),
    ),
  }),
  quickWins: z.array(z.string()),
});

// ===========================================================================
// CONTEXT SERIALIZATION (keep prompts small & relevant)
// ===========================================================================

export interface ChannelContext {
  title: string;
  nicheHint?: string;
  subscriberCount: number;
  videoCount: number;
  totalViews: number;
  description?: string;
  keywords?: string;
  recentVideos: Array<{
    title: string;
    views: number;
    likes: number;
    comments: number;
    publishedAt?: string;
    tags?: string[];
    durationSeconds?: number;
  }>;
  analyticsSummary?: Record<string, number | null>;
}

function compactChannel(ctx: ChannelContext) {
  return JSON.stringify({
    title: ctx.title,
    nicheHint: ctx.nicheHint,
    subscribers: ctx.subscriberCount,
    videos: ctx.videoCount,
    totalViews: ctx.totalViews,
    description: ctx.description?.slice(0, 800),
    keywords: ctx.keywords?.slice(0, 400),
    analyticsSummary: ctx.analyticsSummary,
    recentVideos: ctx.recentVideos.slice(0, 30).map((v) => ({
      title: v.title,
      views: v.views,
      likes: v.likes,
      comments: v.comments,
      publishedAt: v.publishedAt,
      tags: v.tags?.slice(0, 8),
      durationSeconds: v.durationSeconds,
    })),
  });
}

// ===========================================================================
// PUBLIC AI FUNCTIONS
// ===========================================================================

export const ai = {
  async analyzeChannel(userId: string, ctx: ChannelContext, cacheKey?: string) {
    return runStructured({
      feature: "analyzeChannel",
      userId,
      schema: channelAnalysisSchema,
      schemaName: "channel_analysis",
      system: SYSTEM_BASE,
      prompt:
        "Analyze this YouTube channel. Provide qualitative insights; a separate deterministic engine " +
        "computes numeric scores, so focus categoryNotes on WHY each area is strong or weak.\n" +
        "IMPORTANT: For any recommendation with type 'description' or 'channel_description', suggestedValue " +
        "MUST be the complete, ready-to-paste channel description text (real final copy, not an instruction, " +
        "label, summary or placeholder).\n\n" +
        compactChannel(ctx),
      temperature: 0.5,
      maxTokens: 2500,
      cacheKey,
      credits: 2,
    });
  },

  async analyzeVideo(
    userId: string,
    video: {
      title: string;
      description?: string | null;
      tags: string[];
      views: number;
      likes: number;
      comments: number;
      durationSeconds: number;
      publishedAt?: Date | null;
    },
    channelCtx?: { title: string; nicheHint?: string },
  ) {
    return runStructured({
      feature: "analyzeVideo",
      userId,
      schema: videoAnalysisSchema,
      schemaName: "video_analysis",
      system: SYSTEM_BASE,
      prompt:
        `Analyze this video for SEO and growth. Return concrete recommendations.\n` +
        `IMPORTANT: For any recommendation with type 'description', suggestedValue MUST be the complete ` +
        `ready-to-paste YouTube description text (real final copy, not an instruction, label, guide title or placeholder).\n` +
        `Channel: ${channelCtx?.title ?? "unknown"} (${channelCtx?.nicheHint ?? "unknown niche"})\n` +
        JSON.stringify({
          title: video.title,
          description: video.description?.slice(0, 1200),
          tags: video.tags.slice(0, 20),
          views: video.views,
          likes: video.likes,
          comments: video.comments,
          durationSeconds: video.durationSeconds,
          publishedAt: video.publishedAt?.toISOString(),
        }),
      temperature: 0.5,
      maxTokens: 2200,
      credits: 1,
    });
  },

  async analyzeThumbnail(
    userId: string,
    input: { imageUrl?: string; title?: string; description?: string },
  ) {
    return runStructured({
      feature: "analyzeThumbnail",
      userId,
      schema: thumbnailAnalysisSchema,
      schemaName: "thumbnail_analysis",
      system: SYSTEM_BASE,
      prompt:
        "Evaluate this video thumbnail's design. Base judgments on the provided visual description " +
        "and metadata (we cannot transmit arbitrary images here).\n" +
        JSON.stringify(input),
      temperature: 0.4,
      maxTokens: 1200,
      credits: 1,
    });
  },

  async generateVideoTitles(
    userId: string,
    input: { title: string; description?: string | null; tags: string[]; niche?: string },
  ) {
    return runStructured({
      feature: "generateVideoTitles",
      userId,
      schema: titlesSchema,
      schemaName: "video_titles",
      system: SYSTEM_BASE,
      prompt:
        "Generate exactly 5 improved titles. Optimize for topic relevance, clarity, search intent, " +
        "audience interest, keyword placement and accuracy. Avoid misleading clickbait. " +
        "Each title must be <= 100 characters.\n" +
        JSON.stringify(input),
      temperature: 0.8,
      maxTokens: 1200,
      credits: 1,
    });
  },

  async generateVideoDescription(
    userId: string,
    input: { title: string; currentDescription?: string | null; keywords?: string[]; timestamps?: string },
  ) {
    return runStructured({
      feature: "generateVideoDescription",
      userId,
      schema: descriptionSchema,
      schemaName: "video_description",
      system: SYSTEM_BASE,
      prompt:
        "Write a professional YouTube description: strong opening paragraph, clear topic explanation, " +
        "natural keyword usage, call to action, relevant hashtags, and timestamps if provided. " +
        "Return the full description text, hashtags and keywords.\n" +
        JSON.stringify(input),
      temperature: 0.7,
      maxTokens: 1600,
      credits: 1,
    });
  },

  async generateChannelDescription(userId: string, ctx: ChannelContext) {
    return runStructured({
      feature: "generateChannelDescription",
      userId,
      schema: channelDescriptionSchema,
      schemaName: "channel_description",
      system: SYSTEM_BASE,
      prompt:
        "Write a complete, ready-to-paste YouTube channel description (400–900 characters) for this channel. " +
        "Explain who it helps, what topics/videos viewers get, posting style and a short call to action. " +
        "Naturally include relevant keywords. Also suggest 5–10 channel keywords. Return the ACTUAL final " +
        "description text, not instructions, labels, a summary or a placeholder.\n\n" +
        compactChannel(ctx),
      temperature: 0.6,
      maxTokens: 1200,
      credits: 1,
    });
  },

  async generateVideoKeywords(
    userId: string,
    input: { title: string; description?: string | null; niche?: string; trending?: string[] },
  ) {
    return runStructured({
      feature: "generateVideoKeywords",
      userId,
      schema: keywordsSchema,
      schemaName: "video_keywords",
      system: SYSTEM_BASE,
      prompt:
        "Suggest search keywords and tags for this video. Provide intent per keyword and a relevance " +
        "score 0-1. Tags must be <= 30 characters and there should be at most 15 tags. " +
        "When a trending keyword list is provided, include the most relevant trending keywords for " +
        "this video's topic (and close variations) where they match the content. Do not keyword-stuff " +
        "or add unrelated trending terms.\n" +
        JSON.stringify(input),
      temperature: 0.6,
      maxTokens: 1200,
      credits: 1,
    });
  },

  async generateThumbnailConcept(
    userId: string,
    input: { title: string; description?: string | null; niche?: string; style?: string },
  ) {
    return runStructured({
      feature: "generateThumbnailConcept",
      userId,
      schema: thumbnailConceptSchema,
      schemaName: "thumbnail_concept",
      system: SYSTEM_BASE,
      prompt:
        "Design a high-CTR YouTube thumbnail concept. Return descriptive visual details, short on-image " +
        "headline text (<= 6 words), a color palette, and a detailed image-generation prompt (16:9).\n" +
        JSON.stringify(input),
      temperature: 0.8,
      maxTokens: 1200,
      credits: 1,
    });
  },

  async generateContentIdeas(
    userId: string,
    ctx: ChannelContext,
    count = 10,
  ) {
    return runStructured({
      feature: "generateContentIdeas",
      userId,
      schema: ideasSchema,
      schemaName: "content_ideas",
      system: SYSTEM_BASE,
      prompt:
        `Generate ${count} new video ideas based on this channel's niche, past topics, high-performing ` +
        "videos, audience interests and content gaps. Include titles, descriptions, thumbnail concepts, " +
        "target audience, format, rationale and a relevance score 0-100.\n\n" +
        compactChannel(ctx),
      temperature: 0.9,
      maxTokens: 2800,
      credits: 2,
    });
  },

  async generateContentCalendar(
    userId: string,
    ctx: ChannelContext,
    month: string,
  ) {
    return runStructured({
      feature: "generateContentCalendar",
      userId,
      schema: calendarSchema,
      schemaName: "content_calendar",
      system: SYSTEM_BASE,
      prompt:
        `Create a 30-day content calendar for ${month}. Provide dated entries with title, format and ` +
        "rationale. Spread uploads realistically.\n\n" +
        compactChannel(ctx),
      temperature: 0.8,
      maxTokens: 3000,
      credits: 2,
    });
  },

  async analyzeCompetitor(
    userId: string,
    input: {
      competitorTitle: string;
      competitorStats: Record<string, number>;
      recentVideos: Array<{ title: string; publishedAt?: string }>;
      yourNiche?: string;
    },
  ) {
    return runStructured({
      feature: "analyzeCompetitor",
      userId,
      schema: competitorSchema,
      schemaName: "competitor_analysis",
      system: SYSTEM_BASE,
      prompt:
        "Compare this competitor (public data only) against the user's niche. Identify content gaps, " +
        "opportunities and angles worth pursuing. Do NOT claim access to private analytics.\n" +
        JSON.stringify(input),
      temperature: 0.6,
      maxTokens: 1800,
      credits: 2,
    });
  },

  async generateOptimizationPlan(
    userId: string,
    input: {
      channel: { title: string; description?: string | null; keywords?: string | null };
      videos: Array<{ title: string; views: number; likes: number; comments: number; ctr?: number | null }>;
      focus?: string;
    },
  ) {
    return runStructured({
      feature: "generateOptimizationPlan",
      userId,
      schema: optimizationPlanSchema,
      schemaName: "optimization_plan",
      system: SYSTEM_BASE,
      prompt:
        "Produce a prioritized optimization plan. Each recommendation must include currentValue, " +
        "suggestedValue, reason, expectedBenefit (as an estimate, not a guarantee) and priority.\n" +
        JSON.stringify(input),
      temperature: 0.5,
      maxTokens: 2600,
      credits: 2,
    });
  },

  async analyzePerformanceChanges(
    userId: string,
    input: {
      periodA: Record<string, number>;
      periodB: Record<string, number>;
      labelA: string;
      labelB: string;
      optimizations?: Array<{ date: string; operation: string; videoTitle?: string }>;
    },
  ) {
    return runStructured({
      feature: "analyzePerformanceChanges",
      userId,
      schema: performanceSchema,
      schemaName: "performance_changes",
      system: SYSTEM_BASE,
      prompt:
        "Explain what changed between two periods. Clearly distinguish correlation from causation, " +
        "and note when data is insufficient. List improvements, declines, possible causes and caveats.\n" +
        JSON.stringify(input),
      temperature: 0.4,
      maxTokens: 1800,
      credits: 1,
    });
  },

  async generateChannelReport(userId: string, ctx: ChannelContext) {
    return runStructured({
      feature: "generateChannelReport",
      userId,
      schema: reportSchema,
      schemaName: "channel_report",
      system: SYSTEM_BASE,
      prompt:
        "Write a concise channel performance report with highlights, concerns and concrete next steps.\n\n" +
        compactChannel(ctx),
      temperature: 0.5,
      maxTokens: 1800,
      cacheKey: `report:${ctx.title}:${ctx.subscriberCount}:${ctx.videoCount}`,
      credits: 1,
    });
  },

  async generateCommentReplies(
    userId: string,
    input: {
      comment: string;
      author?: string;
      videoTitle?: string;
      channelTitle?: string;
      tone?: string;
    },
  ) {
    return runStructured({
      feature: "generateCommentReplies",
      userId,
      schema: commentRepliesSchema,
      schemaName: "comment_replies",
      system: SYSTEM_BASE,
      prompt:
        "Write 3 ready-to-post replies to this YouTube comment. Match the requested tone (default friendly). " +
        "Be genuinely helpful, concise, human and respectful. Never promise results, never ask for personal data, " +
        "and do not use spam or links. Detect the comment sentiment. Return replies with the tone and a short rationale.\n" +
        JSON.stringify({
          comment: input.comment.slice(0, 2000),
          author: input.author,
          videoTitle: input.videoTitle,
          channelTitle: input.channelTitle,
          tone: input.tone ?? "friendly",
        }),
      temperature: 0.7,
      maxTokens: 900,
      credits: 1,
    });
  },

  async generateAuditFixes(
    userId: string,
    ctx: ChannelContext,
    input: {
      channelAudit: Record<string, unknown>;
      videos: Array<{
        videoId: string;
        title: string;
        description: string;
        tags: string[];
        score: number;
        issues: string[];
      }>;
    },
  ) {
    return runStructured({
      feature: "generateAuditFixes",
      userId,
      schema: auditFixesSchema,
      schemaName: "audit_fixes",
      system: SYSTEM_BASE,
      prompt:
        "Apply these YouTube audit fixes. Return improved channel branding and a corrected entry for EVERY provided videoId.\n" +
        "Rules:\n" +
        "- Keep the same meaning and facts; do not invent claims, numbers or links.\n" +
        "- Fix unusual characters, ALL CAPS, excessive emoji/symbols, keyword stuffing and duplicate/copy-pasted text.\n" +
        "- Title: clear, accurate, keyword-rich, <= 100 characters (aim 30-70), no misleading clickbait.\n" +
        "- Description: 400-1800 characters, natural keyword usage in the first lines, short paragraphs, clear CTA, 1-3 hashtags. Preserve chapter timestamps if present. Avoid spam and repeated lines.\n" +
        "- Tags: 5-15 relevant tags, each <= 30 characters, no duplicates.\n" +
        "- Channel description: 250-1000 characters describing the channel's audience and topics; keywords: 5-15 short phrases.\n" +
        "- Every video returned must use the exact videoId from the input.\n\n" +
        "CHANNEL:\n" +
        compactChannel(ctx) +
        "\n\nAUDIT:\n" +
        JSON.stringify(input.channelAudit) +
        "\n\nVIDEOS TO FIX:\n" +
        JSON.stringify(input.videos),
      temperature: 0.4,
      maxTokens: 4000,
      credits: 2,
    });
  },

  async auditChannelContent(
    userId: string,
    ctx: ChannelContext,
    auditSummary: Record<string, unknown>,
  ) {
    return runStructured({
      feature: "auditChannelContent",
      userId,
      schema: contentAuditSchema,
      schemaName: "content_audit",
      system: SYSTEM_BASE,
      prompt:
        "Act as a YouTube monetization and growth auditor. Using the deterministic audit signals and channel data, " +
        "explain the core issues in plain language and build an actionable video-boost strategy.\n" +
        "Guidance:\n" +
        "- reusedContent.likelihood must be your estimate 0-100 based on duplicates, copy-pasted descriptions, compilations/re-uploads and originality signals; explain what cannot be verified automatically.\n" +
        "- monetization risk must reflect reused content, unusual/spammy text, misleading metadata and thin descriptions. Never claim to know YouTube's internal review result.\n" +
        "- unusualText findings should reference specific problematic patterns (hidden characters, excessive emoji, ALL CAPS, keyword stuffing, repeated lines, suspicious links).\n" +
        "- boostStrategy must be concrete: prioritized steps and specific video fixes likely to increase views (titles, thumbnails, hooks, chapters, packaging, distribution).\n" +
        "- Do not invent metrics that were not provided.\n\n" +
        "CHANNEL:\n" +
        compactChannel(ctx) +
        "\n\nDETERMINISTIC AUDIT SIGNALS:\n" +
        JSON.stringify(auditSummary),
      temperature: 0.4,
      maxTokens: 3000,
      credits: 2,
    });
  },
};

// ===========================================================================
// IMAGE GENERATION
// ===========================================================================

export interface GeneratedImage {
  base64: string;
  mimeType: string;
  revisedPrompt?: string;
}

export async function generateThumbnailImage(
  userId: string,
  prompt: string,
): Promise<GeneratedImage> {
  if (!imageClient) throw new HttpError(500, "OPENAI_API_KEY is not configured for image generation");
  await assertCredits(userId, 4);

  let lastErr: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await imageClient.images.generate({
        model: imageModel(),
        prompt:
          "Create a bold, high-CTR YouTube thumbnail in 16:9 composition. " +
          "No watermarks. Readable focal subject. " +
          prompt,
        size: "1536x1024",
        n: 1,
      });
      const item = res.data?.[0];
      if (!item?.b64_json) throw new Error("Image response had no data");

      await prisma.aIUsage.create({
        data: {
          userId,
          feature: "generateThumbnailImage",
          model: imageModel(),
          credits: 4,
          success: true,
        },
      });
      await consumeCredits(userId, 4);

      return {
        base64: item.b64_json,
        mimeType: "image/png",
        revisedPrompt: item.revised_prompt,
      };
    } catch (err) {
      lastErr = err;
      const status = (err as { status?: number }).status;
      if (status && status !== 429 && status < 500) break;
      if (attempt < 3) await sleep(800 * attempt);
    }
  }

  logger.error({ err: lastErr }, "Thumbnail image generation failed");
  throw new HttpError(502, "Thumbnail image generation failed. Please try again.");
}
