import { Queue } from "bullmq";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";

export const QUEUE_NAMES = {
  channelSync: "channel-sync",
  ai: "ai-analysis",
  thumbnail: "thumbnail-gen",
  scheduler: "scheduler",
} as const;

export type JobName =
  | "sync-channel"
  | "analyze-channel"
  | "analyze-video"
  | "generate-thumbnail"
  | "nightly-sync";

const connection = { url: env.REDIS_URL, maxRetriesPerRequest: null as null };

let queues: Record<string, Queue> | null = null;

function getQueues() {
  if (queues) return queues;
  queues = {
    [QUEUE_NAMES.channelSync]: new Queue(QUEUE_NAMES.channelSync, { connection }),
    [QUEUE_NAMES.ai]: new Queue(QUEUE_NAMES.ai, { connection }),
    [QUEUE_NAMES.thumbnail]: new Queue(QUEUE_NAMES.thumbnail, { connection }),
    [QUEUE_NAMES.scheduler]: new Queue(QUEUE_NAMES.scheduler, { connection }),
  };
  return queues;
}

export interface EnqueueOptions {
  queue: (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];
  name: JobName;
  data: Record<string, unknown>;
  jobId?: string;
}

/** Adds a job. Falls back to a no-op flag if Redis is unreachable. */
export async function getQueueCounts(): Promise<Record<string, Record<string, number>>> {
  if (!env.REDIS_URL) return {};
  try {
    const qs = getQueues();
    const out: Record<string, Record<string, number>> = {};
    for (const [name, q] of Object.entries(qs)) {
      out[name] = await q.getJobCounts("waiting", "active", "completed", "failed", "delayed");
    }
    return out;
  } catch {
    return {};
  }
}

/** Registers repeatable jobs (nightly sync, monthly credit reset). */
export async function scheduleRepeatableJobs() {
  if (!env.REDIS_URL) return false;
  try {
    const qs = getQueues();
    await qs[QUEUE_NAMES.channelSync].add(
      "nightly-sync",
      {},
      { repeat: { pattern: "0 3 * * *" }, jobId: "nightly-sync" },
    );
    return true;
  } catch (err) {
    logger.warn({ err }, "Could not schedule repeatable jobs");
    return false;
  }
}

export async function enqueue(opts: EnqueueOptions): Promise<{ enqueued: boolean; id?: string }> {
  if (!env.REDIS_URL) return { enqueued: false };
  try {
    const q = getQueues()[opts.queue];
    const job = await q.add(opts.name, opts.data, {
      attempts: 3,
      backoff: { type: "exponential", delay: 2000 },
      removeOnComplete: 100,
      removeOnFail: 200,
      jobId: opts.jobId,
    });
    return { enqueued: true, id: job.id };
  } catch (err) {
    logger.warn({ err, name: opts.name }, "Could not enqueue job (Redis unavailable?)");
    return { enqueued: false };
  }
}
