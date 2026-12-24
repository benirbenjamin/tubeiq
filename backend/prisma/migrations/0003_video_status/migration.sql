-- Add video visibility, scheduling and upload status fields
ALTER TABLE "YouTubeVideo" ADD COLUMN IF NOT EXISTS "privacyStatus" TEXT;
ALTER TABLE "YouTubeVideo" ADD COLUMN IF NOT EXISTS "uploadStatus" TEXT;
ALTER TABLE "YouTubeVideo" ADD COLUMN IF NOT EXISTS "publishAt" TIMESTAMP(3);
ALTER TABLE "YouTubeVideo" ADD COLUMN IF NOT EXISTS "madeForKids" BOOLEAN;
ALTER TABLE "YouTubeVideo" ADD COLUMN IF NOT EXISTS "statusSyncedAt" TIMESTAMP(3);
