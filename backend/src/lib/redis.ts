import Redis from "ioredis";
import { env } from "../config/env.js";

/**
 * Redis is OPTIONAL. When REDIS_URL is not set (e.g. a simple Vercel deploy),
 * the app runs without it: background queues are disabled and long-running
 * work is executed inline, and caching becomes a no-op.
 */
const globalForRedis = globalThis as unknown as { redis?: Redis | null };

function createRedis(): Redis | null {
  if (!env.REDIS_URL) return null;
  const client = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    lazyConnect: false,
  });
  client.on("error", (err: Error) => {
    // eslint-disable-next-line no-console
    console.error("[redis] error:", err.message);
  });
  return client;
}

export const redis = globalForRedis.redis ?? createRedis();

if (process.env.NODE_ENV !== "production") globalForRedis.redis = redis;

/** Best-effort cache wrapper. Never throws to callers. */
export const cache = {
  async get<T>(key: string): Promise<T | null> {
    if (!redis) return null;
    try {
      const raw = await redis.get(key);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  },
  async set(key: string, value: unknown, ttlSeconds = 300): Promise<void> {
    if (!redis) return;
    try {
      await redis.set(key, JSON.stringify(value), "EX", ttlSeconds);
    } catch {
      /* ignore */
    }
  },
  async del(...keys: string[]): Promise<void> {
    if (!redis) return;
    try {
      if (keys.length) await redis.del(...keys);
    } catch {
      /* ignore */
    }
  },
};

export const redisEnabled = Boolean(redis);
