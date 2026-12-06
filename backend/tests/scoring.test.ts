import { describe, it, expect } from "vitest";
import { computeChannelHealth } from "../src/services/scoring.js";

const baseVideos = Array.from({ length: 5 }).map((_, i) => ({
  title: `A well written title number ${i}`,
  description: "x".repeat(300),
  tags: ["a", "b", "c"],
  thumbnailUrl: "https://example.com/t.jpg",
  viewCount: 1000,
  likeCount: 80,
  commentCount: 10,
  publishedAt: new Date(Date.now() - i * 7 * 86_400_000),
}));

describe("computeChannelHealth", () => {
  it("returns an overall score between 0 and 100", () => {
    const health = computeChannelHealth({
      title: "Channel",
      description: "y".repeat(300),
      keywords: "growth,tips",
      subscriberCount: 10_000,
      videoCount: 5,
      videos: baseVideos,
      analytics: { averageViewPercentage: 45 },
    });
    expect(health.overall).toBeGreaterThanOrEqual(0);
    expect(health.overall).toBeLessThanOrEqual(100);
    expect(health.categories).toHaveLength(9);
  });

  it("penalizes missing descriptions and tags", () => {
    const weak = computeChannelHealth({
      title: "Channel",
      description: "",
      keywords: "",
      subscriberCount: 10_000,
      videoCount: 1,
      videos: [{ ...baseVideos[0], description: "", tags: [], thumbnailUrl: null }],
      analytics: null,
    });
    const strong = computeChannelHealth({
      title: "Channel",
      description: "y".repeat(400),
      keywords: "growth,tips,seo",
      subscriberCount: 10_000,
      videoCount: 5,
      videos: baseVideos,
      analytics: { averageViewPercentage: 55 },
    });
    expect(weak.overall).toBeLessThan(strong.overall);
  });
});
