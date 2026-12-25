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
    // Never let a slow/unreachable Redis hang a serverless request.
    maxRetriesPerRequest: 1,
    enableReadyCheck: false,
    enableOfflineQueue: false,
    connectTimeout: 3000,
    commandTimeout: 3000,
    retryStrategy: (times: number) => (times > 3 ? null : Math.min(times * 250, 1000)),
  });
  client.on("error", (err: Error) => {
    // eslint-disable-next-line no-console
    console.error("[redis] error:", err.message);
  });
  return client;
}

function withTimeout<T>(promise: Promise<T>, ms = 3000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Redis operation timed out")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export const redis = globalForRedis.redis ?? createRedis();

if (process.env.NODE_ENV !== "production") globalForRedis.redis = redis;

/** Best-effort cache wrapper. Never throws to callers. */
export const cache = {
  async get<T>(key: string): Promise<T | null> {
    if (!redis) return null;
    try {
      const raw = await withTimeout(redis.get(key));
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  },
  async set(key: string, value: unknown, ttlSeconds = 300): Promise<void> {
    if (!redis) return;
    try {
      await withTimeout(redis.set(key, JSON.stringify(value), "EX", ttlSeconds));
    } catch {
      /* ignore */
    }
  },
  async del(...keys: string[]): Promise<void> {
    if (!redis) return;
    try {
      if (keys.length) await withTimeout(redis.del(...keys));
    } catch {
      /* ignore */
    }
  },
};

export const redisEnabled = Boolean(redis);
