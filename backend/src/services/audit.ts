import { prisma } from "../lib/prisma.js";
import { logger } from "../lib/logger.js";

export async function audit(
  action: string,
  opts: { userId?: string | null; metadata?: unknown; ipAddress?: string | null } = {},
) {
  try {
    await prisma.auditLog.create({
      data: {
        action,
        userId: opts.userId ?? null,
        metadata: (opts.metadata as object) ?? undefined,
        ipAddress: opts.ipAddress ?? null,
      },
    });
  } catch (err) {
    logger.warn({ err, action }, "Failed to write audit log");
  }
}
